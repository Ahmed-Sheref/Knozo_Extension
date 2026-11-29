import mongoose from 'mongoose';

const schema = new mongoose.Schema(
{
    userId: { type: String, required: true, index: true },
    key: { type: String, required: true, unique: true },
    providerId: { type: String, index: true, sparse: true },
    kind: { type: String, enum: ['test', 'weekly'], required: true },
    status:
    {
        type: String,
        enum: ['pending', 'accepted', 'delivered', 'bounced', 'complained', 'failed', 'uncertain'],
        default: 'pending'
    },
    errorCode: String,
    lastEventAt: Date,
    articleIds: [{ type: mongoose.Schema.Types.ObjectId }],
    finalizedAt: Date
}, { timestamps: true });

export default mongoose.model('EmailDelivery', schema);
