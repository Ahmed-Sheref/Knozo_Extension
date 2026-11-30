import jwt from "jsonwebtoken";

const createAppToken = (user) =>
{
    const secret = process.env.JWT_SECRET;

    if (!secret)
    {
        throw new Error(
            "JWT_SECRET is missing inside createAppToken"
        );
    }

    return jwt.sign(
        {
            userId: user.userId,
            authVersion: user.authVersion || 0,
            mongoId: user._id.toString()
        },
        secret,
        {
            expiresIn: process.env.JWT_EXPIRES_IN || "365d"
        }
    );
};

export
{
    createAppToken
};
