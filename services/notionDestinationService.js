import { randomUUID } from "node:crypto";
import ConnectedAccount from "../Models/ConnectedAccount.js";
import notionCredentials from "./notionCredentials.js";
import notionApi from "../integrations/notion/notionApi.js";
import { notionFailure } from "../integrations/notion/notionErrors.js";
import { destinationInput, notionId, searchInput, selectedNotionDestination } from "../validators/notionValidator.js";
import { normalizeNotionDestination, validateNotionSearchResponse, assertNotionResource, singleNotionDataSourceId, assertNotionDatabaseParent, notionDestinationSchema } from "../integrations/notion/notionDestinationValidation.js";

export const createNotionDestinationService = ({ api = notionApi, credentials = notionCredentials, ConnectedAccountModel = ConnectedAccount } = {}) =>
{
    const discover = async ({ userId, query = {} }) =>
    {
        const body = searchInput(query);
        const { data } = await api.request(
        {
            userId,
            method: "POST",
            path: "/search",
            body
        });

        validateNotionSearchResponse(data);

        const results = [];

        for (const resource of data.results)
        {
            if (!["page", "data_source"].includes(resource?.object))
            {
                continue;
            }
            if (resource.in_trash || resource.is_archived)
            {
                continue;
            }

            results.push(normalizeNotionDestination(resource));
        }

        return {
            destinations: results,
            hasMore: data.has_more,
            nextCursor: data.has_more ? notionId(data.next_cursor) : null
        };
    };

    const verify = async ({ userId, destination, connection, deadline }) =>
    {
        let { id, type } = destinationInput({ destinationId: destination?.id, destinationType: destination?.type });
        let resourcePath = "data_sources";

        if (type === "page")
        {
            resourcePath = "pages";
        }
        else if (type === "database")
        {
            resourcePath = "databases";
        }

        let response = await api.request(
        {
            userId,
            method: "GET",
            path: `/${resourcePath}/${id}`,
            connection,
            deadline
        });

        assertNotionResource(response.data, type, id);

        if (type === "database")
        {
            // Modern databases are containers. Never pick one of several sources.
            const databaseId = id;

            id = singleNotionDataSourceId(response.data);
            type = "data_source";
            response = await api.request(
            {
                userId,
                method: "GET",
                path: `/data_sources/${id}`,
                connection: connection || response.connection,
                deadline
            });
            assertNotionResource(response.data, type, id);
            assertNotionDatabaseParent(response.data, databaseId);
        }

        const { titleProperty, tagProperties } = notionDestinationSchema(response.data, type);

        return {
            destination: { ...normalizeNotionDestination(response.data), id, type },
            titleProperty,
            tagProperties,
            connection: response.connection
        };
    };

    const persist = async (userId, connection, selection) =>
    {
        let updated;

        try
        {
            updated = await ConnectedAccountModel.findOneAndUpdate(
            {
                _id: connection.accountId,
                userId,
                provider: "notion",
                connected: true,
                providerAccountId: connection.providerAccountId,
                encryptedAccessToken: connection.credentialVersion
            },
            {
                $set: { "metadata.notionDestination": selection }
            },
            {
                new: true,
                runValidators: true
            }).select("_id");
        }
        catch
        {
            throw notionFailure("NOTION_PERSISTENCE_FAILED");
        }

        if (!updated)
        {
            throw notionFailure("NOTION_CONNECTION_CHANGED");
        }
    };

    const select = async ({ userId, body }) =>
    {
        const verified = await verify({ userId, destination: destinationInput(body) });

        await persist(
            userId,
            verified.connection,
            {
                id: verified.destination.id,
                type: verified.destination.type,
                selectionId: randomUUID()
            });

        return { destination: verified.destination };
    };

    const getSelection = async ({ userId }) =>
    {
        const { connection } = await credentials.getForUser({ userId });

        if (!connection.destination)
        {
            return { destination: null };
        }

        const { id, type } = selectedNotionDestination(connection);

        return { destination: { id, type } };
    };

    const clear = async ({ userId }) =>
    {
        const { connection } = await credentials.getForUser({ userId });

        await persist(userId, connection, null);

        return { destination: null };
    };

    return {
        discover,
        verify,
        select,
        getSelection,
        clear
    };
};

export default createNotionDestinationService();
