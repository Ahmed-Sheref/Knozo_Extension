import mongoose from "mongoose";

const schema = new mongoose.Schema(
{
    userId: { type: String, required: true },
    period: { type: String, required: true },
    kind: { type: String, enum: ["summaries", "ask", "semantic"], required: true },
    used: { type: Number, default: 0, min: 0 },
    reservations: { type: [{ _id: false, id: String, expiresAt: Date }], default: [], select: false }
}, { timestamps: true });

schema.index({ userId: 1, period: 1, kind: 1 }, { unique: true });

export default mongoose.models.UsageCounter || mongoose.model("UsageCounter", schema);
