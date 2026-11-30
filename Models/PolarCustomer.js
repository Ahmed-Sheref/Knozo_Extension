import mongoose from "mongoose";

const schema = new mongoose.Schema(
{
    environment: { type: String, enum: ["sandbox", "production"], required: true },
    userId: { type: String, required: true },
    polarCustomerId: { type: String, required: true }
}, { timestamps: true });

schema.index({ environment: 1, userId: 1 }, { unique: true });

schema.index({ environment: 1, polarCustomerId: 1 }, { unique: true });

export default mongoose.models.PolarCustomer || mongoose.model("PolarCustomer", schema);
