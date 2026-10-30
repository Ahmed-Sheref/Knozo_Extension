import axios from 'axios';

const TICKTICK_AUTH_URL = 'https://ticktick.com/oauth/authorize';
const TICKTICK_TOKEN_URL = 'https://ticktick.com/oauth/token';
const TICKTICK_API_URL = 'https://api.ticktick.com/open/v1';


// Build OAuth URL

export const getAuthUrl = (state) =>
{
    const params = new URLSearchParams(
    {
        client_id: process.env.TICKTICK_CLIENT_ID,
        redirect_uri: process.env.TICKTICK_REDIRECT_URI,
        response_type: 'code',
        scope: 'tasks:write tasks:read',
        state
    });

    return `${TICKTICK_AUTH_URL}?${params.toString()}`;
};



// Exchange code -> access token

export const exchangeToken = async (code) =>
{
    try
    {
        const credentials = Buffer.from(`${process.env.TICKTICK_CLIENT_ID}:${process.env.TICKTICK_CLIENT_SECRET}`).toString('base64');

        const response = await axios.post(
            TICKTICK_TOKEN_URL,
            new URLSearchParams(
            {
                code,
                grant_type: 'authorization_code',
                redirect_uri: process.env.TICKTICK_REDIRECT_URI
            }),
            {
                headers:
                {
                    'Authorization': `Basic ${credentials}`,
                    'Content-Type': 'application/x-www-form-urlencoded'
                }
            }
        );

        return response.data;
    }
    catch (error)
    {
        throw new Error(`Failed to exchange token: ${error.message}`);
    }
};

export const createTickTickTask = async (accessToken, { title, rawText, tags, projectId }) =>
{
    try
    {
        // const projectId = projectId;

        const response = await axios.post(
            `${TICKTICK_API_URL}/task`,
            {
                title,
                projectId,
                content: rawText || '',
                tags: tags || [],
                kind: 'NOTE'
            },
            {
                headers: { 'Authorization': `Bearer ${accessToken}` },
                timeout: 20000,
                maxRedirects: 0
            }
        );

        console.log('[TICKTICK] Task created:', response.data.id);
        return response.data;
    }
    catch (error)
    {
        throw error;
    }
};

export const getTickTickProjects = async (accessToken) =>
{
    const response = await fetch("https://api.ticktick.com/open/v1/project", 
    {
        method: "GET",
        redirect: "error",
        signal: AbortSignal.timeout(15000),
        headers: 
        {
            Authorization: `Bearer ${accessToken}`
        }
    });

    if (!response.ok)
    {
        throw new Error("Failed to fetch TickTick projects");
    }

    return response.json();
};

export const createTickTickProject = async (accessToken,projectName) =>
{
    const response = await fetch(
        "https://api.ticktick.com/open/v1/project",
        {
            method: "POST",
            redirect: "error",
            signal: AbortSignal.timeout(15000),

            headers:
            {
                Authorization: `Bearer ${accessToken}`,
                "Content-Type": "application/json"
            },

            body: JSON.stringify(
            {
                name: projectName,
                color: "#4772FA",
                viewMode: "list",
                kind: "NOTE"
            })
        }
    );

    const data = await response.json();

    if (!response.ok)
    {
        throw new Error(
            data?.message ||
            "Failed to create TickTick project"
        );
    }

    return data;
};
