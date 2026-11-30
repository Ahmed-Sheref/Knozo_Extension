import mongoose from "mongoose";

const schema = new mongoose.Schema(
{
    environment: { type: String, enum: ["sandbox", "production"], required: true },
    deliveryId: { type: String, required: true },
    eventType: { type: String, required: true },
    payloadHash: { type: String, required: true, select: false },
    // Only normalized subscription facts; never raw customer addresses or tokens.
    snapshot: { type: mongoose.Schema.Types.Mixed, select: false },
    status:
    {
        type: String,
        enum: ["received", "processing", "processed", "ignored", "failed"],
        default: "received"
    },
    attempts: { type: Number, default: 0 },
    errorCode: { type: String, default: null },
    processedAt: Date
}, { timestamps: true });

schema.index({ environment: 1, deliveryId: 1 }, { unique: true });

schema.index({ status: 1, createdAt: 1 });

export default mongoose.models.PolarWebhookEvent || mongoose.model("PolarWebhookEvent", schema);
