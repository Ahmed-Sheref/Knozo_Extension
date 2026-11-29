import mongoose from "mongoose";

const userSchema = new mongoose.Schema(
{
    userId:
    {
        type: String,
        required: true,
        unique: true,
        trim: true
    },
    email: { type: String, trim: true, default: null },
    authVersion: { type: Number, default: 0 },
    // Channels
    weeklyEmailEnabled: { type: Boolean, default: false },
    emailSuppressed: { type: Boolean, default: false },
    verifiedEmail: { type: String, default: null, select: false },
    timezone: { type: String, default: "UTC" },
    aiOutputLanguage: { type: String, enum: ['auto', 'en', 'ar'], default: undefined },
    language: { type: String, enum: ['en', 'ar'], default: 'en' },
    lastWeeklyEmailAt: { type: Date, default: null },
    weeklyEmailClaim: { type: String, default: null, select: false },
    // Retired integration fields retained for existing records; no delivery
    // worker, webhook or API exposes or uses them.
    telegramChatId: { type: String, default: null },
    telegramConnected: { type: Boolean, default: false },
    // Preferences
    receiveTelegramQuiz: { type: Boolean, default: false },
    useSummaryAi: { type: Boolean, default: true },
    useTagsAi: { type: Boolean, default: true },
    useQuiz: { type: Boolean, default: true },
    mergeSummary: { type: Boolean, default: false },
    // TickTick
    tickTickTokenHash: { type: String, unique: true, sparse: true },
    tickTickAccessToken: { type: String, default: null },
    tickTickRefreshToken: { type: String, default: null },
    tickTickConnected: { type: Boolean, default: false }
}, { timestamps: true });

const User = mongoose.model("User", userSchema);

export default User;
