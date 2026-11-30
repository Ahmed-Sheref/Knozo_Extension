import mongoose from "mongoose";

const webSessionSchema = new mongoose.Schema(
{
    tokenHash:
    {
        type: String,
        required: true,
        unique: true,
        select: false
    },
    userId: { type: String, required: true, index: true },
    // Display-only profile captured at sign-in. Lives and expires with the session; never used for auth.
    displayName:
    {
        type: String,
        trim: true,
        maxlength: 120,
        default: null
    },
    email:
    {
        type: String,
        trim: true,
        maxlength: 254,
        default: null
    },
    expiresAt: { type: Date, required: true }
}, { timestamps: true });

webSessionSchema.index({ expiresAt: 1 }, { expireAfterSeconds: 0 });

export default mongoose.models.WebSession || mongoose.model("WebSession", webSessionSchema);
