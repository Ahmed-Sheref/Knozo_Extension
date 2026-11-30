import mongoose from "mongoose";

const webOAuthStateSchema = new mongoose.Schema(
{
    stateHash: { type: String, required: true, unique: true },
    browserHash: { type: String, required: true, select: false },
    googleNonce: { type: String, required: true },
    googleCodeVerifier: { type: String, required: true, select: false },
    redirectUri: { type: String, required: true },
    returnTo: { type: String, default: null },
    expiresAt: { type: Date, required: true }
}, { timestamps: true });

webOAuthStateSchema.index({ expiresAt: 1 }, { expireAfterSeconds: 0 });

export default mongoose.models.WebOAuthState || mongoose.model("WebOAuthState", webOAuthStateSchema);
