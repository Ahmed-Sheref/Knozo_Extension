# Production Setup Guide

> Polar Sandbox integration now requires **Node.js 24+** (`@polar-sh/sdk@1.3.3`),
> superseding the earlier Node 22 minimum below. See
> [Polar billing setup](docs/polar-billing.md). The existing VM must be upgraded
> separately before running this version. No deployment or VM change was made.

> Deployment check (2026-11-27): the current `google-auth-library@11.3.1`
> and its dependencies declare Node.js >=22. The requested Node.js 20 VM target
> is incompatible with this dependency tree. Tests were run with Node 22.16.0.
> Resolve the runtime choice before deployment; no VM configuration was changed.
> Telegram, its webhook, scheduled quiz delivery and SDK have been removed.
> See [the engineering audit](docs/engineering-audit.md) for actual verification.

## 📁 File Structure

```
middleware/
├── errorMiddleware.js    # Global error handling middleware
└── rateLimiter.js      # Rate limiting configurations

utils/
├── errorHandler.js       # Centralized error handling utility
└── ...existing files

Routes/
├── contentRoute.js       # Updated with asyncHandler
├── userRoute.js         # Updated with asyncHandler
└── ...existing routes

index.js                 # Updated with middleware integration
```

## 🚀 Implementation Complete

### 1. Rate Limiting (`middleware/rateLimiter.js`)

Rate limiting is **off by default**. Set `RATE_LIMIT_ENABLED=true` before starting the
server to opt in, then restart the process. Only the exact string `true` enables it.

- General budget: 100 requests per 15 minutes per IP, after Swagger middleware.
- OAuth budget: 30 requests per 15 minutes per IP, shared across `/api/v1/ticktick`,
  `/api/v1/auth/google`, and the `/link` and `/callback` paths under both
  `/api/v1/integrations/ticktick` and `/api/v1/integrations/notion`.
- `GET /api/v1/content/:contentId/sync-status` is exempt, including a trailing slash
  and case variations accepted by Express. Polling consumes no limiter budget and
  continues even if other requests exhaust the budget. Authentication still applies.
- Notion status, destinations and content sync use only the general budget.
- Exceeding either active budget returns 429 with the existing JSON error format
  and rate-limit/Retry-After headers.
- The exported strict (20) and API (200) limiters remain available but are not mounted.

Limits use the process-local memory store. Multiple server processes have separate
budgets; restarts reset counters. Proxy trust must match the real deployment before
relying on per-client IP limits. This change does not enable `trust proxy`.
These controls are implemented; this guide is not a production-readiness assessment.

### 2. Error Handling (`utils/errorHandler.js`)

**Handles:**
- ✅ Mongoose CastError, ValidationError, DuplicateKey
- ✅ ObjectId format errors
- ✅ JWT errors (if implemented)
- ✅ Async errors without status
- ✅ Development vs Production responses

**Response Format:**
```json
{
  "status": "error",
  "message": "Error description",
  "stack": "stack trace (development only)",
  "type": "ErrorType",
  "details": [...],
  "field": "fieldName"
}
```

### 3. Middleware Integration (`middleware/errorMiddleware.js`)

- **404 Handler**: Catches undefined routes
- **Global Error Handler**: Last middleware in stack
- **Async Handler Wrapper**: Eliminates try/catch blocks
- **Request Logger**: Optional debugging middleware

## 🔧 Integration in `index.js`

```javascript
import { installRateLimiting } from './middleware/rateLimiter.js';

// After parsing, request logging and setupSwagger(app), before API routers:
installRateLimiting(app); // no-op unless RATE_LIMIT_ENABLED=true

// Mount existing routers with their existing authentication middleware.
// Keep notFound and globalErrorHandler after all routers.
```

## 📝 Route Usage Example

### Before (with try/catch):
```javascript
router.post('/email', async (req, res) => {
    try {
        // ...logic
        res.json({ status: 'success' });
    } catch (error) {
        res.status(500).json({ 
            status: 'error', 
            message: error.message 
        });
    }
});
```

### After (with asyncHandler):
```javascript
import { asyncHandler } from '../middleware/errorMiddleware.js';

router.post('/email', asyncHandler(async (req, res) => {
    const validationError = validateInput(req.body);
    
    if (validationError) {
        const error = new Error(validationError);
        error.status = 400;
        throw error;  // Will be caught by global handler
    }

    // ...logic
    res.json({ status: 'success' });
}));
```

## 🛡️ Security Benefits

### Rate Limiting:
- Prevents DoS attacks
- Protects sensitive endpoints
- Configurable per-route limits
- Proper JSON error responses

### Error Handling:
- No sensitive data leaks in production
- Consistent error format
- Centralized logging
- Automatic async error catching

## 🔄 Environment Variables

Add to your `.env` file:
```env
NODE_ENV=production  # or development
RATE_LIMIT_ENABLED=false  # set true to opt in; restart required
```

## 📊 Rate Limit Responses

When limits are exceeded:
```json
{
  "status": "error",
  "message": "Too many requests from this IP, please try again later.",
  "retryAfter": "15 minutes"
}
```

Headers included:
- `RateLimit-Limit`: Max requests per window
- `RateLimit-Remaining`: Remaining requests
- `RateLimit-Reset`: Time when limit resets

## 🚨 Error Examples

### Validation Error (400):
```json
{
  "status": "error",
  "message": "Validation Error: email is required and must be a non-empty string, userId is required and must be a non-empty string",
  "type": "ValidationError",
  "details": ["email is required and must be a non-empty string", "userId is required and must be a non-empty string"]
}
```

### Duplicate Key Error (409):
```json
{
  "status": "error", 
  "message": "userId already exists",
  "type": "DuplicateKeyError",
  "field": "userId"
}
```

### Cast Error (400):
```json
{
  "status": "error",
  "message": "Invalid _id: invalidObjectId",
  "type": "CastError"
}
```

## Implemented Middleware

1. **Centralized Error Handling**: All errors handled consistently
2. **Rate Limiting**: Opt-in general and OAuth budgets; polling exemption
3. **Security**: No stack traces in production
4. **Logging**: Structured error logging with context
5. **Performance**: Reduced boilerplate code
6. **Maintainability**: Modular, reusable components

## 🧪 Testing

Test rate limiting:
```bash
# With RATE_LIMIT_ENABLED=true, general budget permits 100 requests; auth still applies
for i in {1..101}; do
  curl -X POST http://localhost:3000/api/v1/content \
    -H "Content-Type: application/json" \
    -d '{"userId":"test","title":"test","rawText":"test"}'
done

# With RATE_LIMIT_ENABLED=true, test OAuth budget (429 after 30 requests)
for i in {1..31}; do
  curl http://localhost:3000/api/v1/ticktick/auth
done
```

Test error handling:
```bash
# Invalid ObjectId
curl http://localhost:3000/api/v1/content/user/invalidId

# Missing required fields
curl -X POST http://localhost:3000/api/v1/content \
  -H "Content-Type: application/json" \
  -d '{"title":"test"}'  # Missing userId and rawText
```

## 📦 Dependencies Added

```bash
npm install express-rate-limit
```

All existing functionality preserved! 🎉
