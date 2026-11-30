// Read-only. Never creates checkout, products, customers or payments.
import 'dotenv/config';
import { getPolarConfig, getPolarClient } from '../integrations/polar/polarClient.js';
try {
    const config = getPolarConfig();
    if (config.environment !== 'sandbox') throw new Error();
    const client = getPolarClient();
    let valid = true;
    for (const [interval, id] of Object.entries(config.products)) {
        const product = await client.products.get(id);
        const expected = interval === 'monthly' ? 499 : 3199;
        const prices = (product.prices || []).map(price => ({ amount: price.price_amount, currency: price.price_currency, type: price.amount_type }));
        const correct = product.is_recurring === true && product.is_archived === false && product.recurring_interval === (interval === 'monthly' ? 'month' : 'year') &&
            prices.some(price => price.amount === expected && price.currency === 'usd');
        valid &&= correct;
        console.log(JSON.stringify({ interval, configuredIdMatches: product.id === id, recurringInterval: product.recurring_interval, archived: product.is_archived, prices, accepted: correct }));
    }
    if (!valid) process.exitCode = 1;
} catch (error) {
    console.error('Sandbox product verification unavailable. No provider data changed.', {
        status: Number.isInteger(error?.status) ? error.status : Number.isInteger(error?.statusCode) ? error.statusCode : null,
        code: ['ENOTFOUND', 'ECONNREFUSED', 'ETIMEDOUT'].includes(error?.cause?.code) ? error.cause.code : 'PROVIDER_OR_CONFIGURATION_REJECTED'
    }); process.exitCode = 1;
}
