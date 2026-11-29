import EmailDelivery from '../Models/EmailDelivery.js';
import User from '../Models/User.js';
import analyticsService from './readingAnalyticsService.js';

export function createEmailEventService(
{
    Deliveries = EmailDelivery,
    Users = User,
    analytics = Deliveries === EmailDelivery ? analyticsService : { record: async () => {} }
} = {})
{
    return {
        async process(event)
        {
            const types = {
                'email.delivered': 'delivered',
                'email.bounced': 'bounced',
                'email.complained': 'complained',
                'email.failed': 'failed',
                'email.suppressed': 'bounced'
            };
            const status = types[event?.type];

            if (!status)
            {
                return;
            }

            const id = event?.data?.email_id;
            const at = new Date(event?.created_at);

            if (typeof id !== 'string' || id.length > 200 || !Number.isFinite(at.getTime()))
            {
                throw new Error('Invalid email event');
            }

            const delivery = await Deliveries.findOne({ providerId: id }).lean();

            if (!delivery)
            {
                throw new Error('Email acknowledgement pending');
            }
            if (['bounced', 'complained'].includes(status))
            {
                await Users.updateOne({ userId: delivery.userId }, { $set: { emailSuppressed: true } });
            }

            await Deliveries.updateOne(
            {
                _id: delivery._id,
                status: { $nin: ['bounced', 'complained'] },
                ...(!['bounced', 'complained'].includes(status) ? { $or: [{ lastEventAt: null }, { lastEventAt: { $lte: at } }] } : {})
            },
            {
                $set: { status, lastEventAt: at }
            });

            if (delivery.kind === 'weekly')
            {
                await analytics.record(
                {
                    key: `provider:${id}:${status}`,
                    userId: delivery.userId,
                    type: status,
                    campaignId: delivery._id
                });
            }
        }
    };
}

export default createEmailEventService();
