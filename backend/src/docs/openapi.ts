export const openApiSpec = {
  openapi: '3.0.3',
  info: {
    title: 'LightCare Telemedicine API',
    version: '1.0.0',
    description:
      'Low-bandwidth 2G/3G Smart Telemedicine Platform REST API (Mangaluru, Karnataka). Supports Patient, Doctor, Admin, and Hospital portals, double-booking-proof appointments, Razorpay payment signature verification, Google Places hospital discovery, WebRTC consultation rooms, and signed private medical file access.',
  },
  servers: [{ url: '/api/v1', description: 'LightCare API v1' }],
  components: {
    securitySchemes: {
      bearerAuth: { type: 'http', scheme: 'bearer', bearerFormat: 'JWT' },
    },
  },
  paths: {
    '/health': { get: { summary: 'API & Database Healthcheck', responses: { '200': { description: 'Healthy' } } } },
    '/public/stats': { get: { summary: 'Verified public platform counts', responses: { '200': { description: 'Stats' } } } },
    '/public/specializations': { get: { summary: 'Active medical specializations', responses: { '200': { description: 'List' } } } },
    '/auth/register/patient': { post: { summary: 'Register patient account', responses: { '201': { description: 'Created' } } } },
    '/auth/register/doctor': { post: { summary: 'Register doctor (pending admin verification)', responses: { '201': { description: 'Created' } } } },
    '/auth/register/hospital': { post: { summary: 'Register hospital portal', responses: { '201': { description: 'Created' } } } },
    '/auth/login': { post: { summary: 'Authenticate via email or phone', responses: { '200': { description: 'JWT tokens' } } } },
    '/auth/refresh': { post: { summary: 'Rotate refresh token & issue new access token', responses: { '200': { description: 'Tokens' } } } },
    '/doctors': { get: { summary: 'Paginated verified doctor discovery with filters', responses: { '200': { description: 'Doctors list' } } } },
    '/doctors/{id}/slots': { get: { summary: 'Compute available consultation slots for date', responses: { '200': { description: 'Slots' } } } },
    '/appointments/reserve': { post: { summary: 'Transactional double-booking-proof slot reservation', security: [{ bearerAuth: [] }], responses: { '201': { description: 'Reserved' }, '409': { description: 'Slot conflict' } } } },
    '/appointments/sync-offline': { post: { summary: 'Idempotent PWA offline booking queue sync', security: [{ bearerAuth: [] }], responses: { '200': { description: 'Sync summary' } } } },
    '/payments/create-order': { post: { summary: 'Create Razorpay order', security: [{ bearerAuth: [] }], responses: { '201': { description: 'Order created' } } } },
    '/payments/verify': { post: { summary: 'Server-side Razorpay HMAC-SHA256 verification', security: [{ bearerAuth: [] }], responses: { '200': { description: 'Verified' } } } },
    '/payments/webhook': { post: { summary: 'Idempotent Razorpay webhook receiver', responses: { '200': { description: 'Processed' } } } },
    '/consultations/{id}': { get: { summary: 'Consultation room state & text packets', security: [{ bearerAuth: [] }], responses: { '200': { description: 'Consultation' } } } },
    '/prescriptions': { post: { summary: 'Issue versioned digital prescription & PDF', security: [{ bearerAuth: [] }], responses: { '201': { description: 'Issued' } } } },
    '/records': { get: { summary: 'Authorized private medical records list', security: [{ bearerAuth: [] }], responses: { '200': { description: 'Records' } } } },
    '/hospitals/nearby': { get: { summary: 'Google Places (New) Mangaluru nearby hospital search', responses: { '200': { description: 'Hospitals' } } } },
    '/admin/analytics': { get: { summary: 'Admin dashboard aggregated analytics', security: [{ bearerAuth: [] }], responses: { '200': { description: 'Analytics' } } } },
  },
};
