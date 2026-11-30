import mongoose from "mongoose";

const schema = new mongoose.Schema(
{
    environment: { type: String, enum: ["sandbox", "production"], required: true },
    userId: { type: String, required: true },
    polarCustomerId: { type: String, required: true },
    polarSubscriptionId: { type: String, required: true },
    polarProductId: { type: String, required: true },
    plan: { type: String, enum: ["monthly", "yearly"], required: true },
    status: { type: String, required: true },
    currency: { type: String, required: true },
    amount: { type: Number, min: 0, required: true },
    billingInterval: { type: String, enum: ["month", "year"], required: true },
    currentPeriodStart: Date,
    currentPeriodEnd: Date,
    trialStart: Date,
    trialEnd: Date,
    cancelAtPeriodEnd: { type: Boolean, default: false },
    canceledAt: Date,
    endsAt: Date,
    endedAt: Date,
    startedAt: Date,
    resourceModifiedAt: { type: Date, required: true },
    lastEventAt: { type: Date, required: true },
    lastEventPriority: { type: Number, required: true },
    lastEventType: { type: String, required: true },
    lastDeliveryId: { type: String, required: true, select: false }
}, { timestamps: true });

schema.index({ environment: 1, polarSubscriptionId: 1 }, { unique: true });

schema.index({ environment: 1, userId: 1, resourceModifiedAt: -1 });

export default mongoose.models.Subscription || mongoose.model("Subscription", schema);
