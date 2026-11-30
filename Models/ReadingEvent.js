import mongoose from 'mongoose';

const schema = new mongoose.Schema(
{
    key: { type: String, required: true, unique: true },
    userId: { type: String, required: true },
    type:
    {
        type: String,
        required: true,
        enum: ['generated', 'skipped', 'send_attempt', 'delivered', 'bounced', 'complained', 'failed', 'digest_click', 'finished', 'snoozed', 'return', 'opt_out']
    },
    campaignId: { type: mongoose.Schema.Types.ObjectId, default: null },
    contentId: { type: mongoose.Schema.Types.ObjectId, default: null },
    eligibleCount: Number,
    selectedCount: Number,
    reason: { type: String, enum: ['no_eligible_articles', 'opt_out', 'not_pro'], default: undefined },
    at: { type: Date, required: true, default: Date.now }
}, { versionKey: false });

schema.index({ userId: 1, type: 1, at: -1 });

schema.index({ campaignId: 1, type: 1 });

schema.index({ at: 1 }, { expireAfterSeconds: 180 * 86400 });

export default mongoose.model('ReadingEvent', schema);
