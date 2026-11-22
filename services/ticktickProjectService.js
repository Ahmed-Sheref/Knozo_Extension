import User from "../Models/User.js";
import { getTickTickAccessToken } from "./ticktickCredentials.js";
import { getTickTickProjects, createTickTickProject } from "../integrations/ticktick/ticktick.js";

export const createTickTickProjectService = (
{
    UserModel = User,
    getAccessToken = getTickTickAccessToken,
    listProjects = getTickTickProjects,
    createProject = createTickTickProject
} = {}) =>
{
    const accessTokenFor = async userId =>
    {
        const user = await UserModel.findOne({ userId });

        return getAccessToken(userId, user);
    };

    return {
        async listProjects(userId)
        {
            const accessToken = await accessTokenFor(userId);

            return accessToken ? { connected: true, data: await listProjects(accessToken) } : { connected: false };
        },
        async createProject(userId, name)
        {
            const accessToken = await accessTokenFor(userId);

            return accessToken ? { connected: true, data: await createProject(accessToken, name) } : { connected: false };
        }
    };
};

export default createTickTickProjectService();
