import express from 'express';
import cors from 'cors';
import cookieParser from 'cookie-parser';
import { config } from './config.js';
import { pool, initSchema } from './db.js';
import { requireAuth, requireOrg, requireSuperAdmin } from './middleware/auth.js';
import { getHealth } from './routes/health.js';
import { signup, login, logout, me } from './routes/auth.js';
import {
  listOrganizations,
  createOrganization,
  updateOrganization,
  resetOrganizationPassword,
  deleteOrganization,
} from './routes/superAdmin.js';
import { listEmployees, getEmployee, createEmployee, updateEmployee, deleteEmployee } from './routes/employees.js';
import { listAttendance, getAttendanceRecord, upsertAttendance, bulkUpsertAttendance, deleteAttendanceRecord, getAttendanceByEmployee, getAttendanceByDate } from './routes/attendance.js';
import { listAdvances, getAdvance, createAdvance, updateAdvance, deleteAdvance, updateAdvanceRecovery } from './routes/advances.js';
import { listAdjustments, upsertAdjustment, deleteAdjustment, listPayrollMonths, getPayrollMonth, finalizePayrollMonth, updateAdvancesFromPayroll } from './routes/payroll.js';
import { listActivities, createActivity } from './routes/activities.js';
import { getSettings, updateSettings } from './routes/settings.js';
import { resetDatabase, importBackup } from './routes/admin.js';
import { HttpError } from './validate.js';

const app = express();
app.set('trust proxy', 1);

const corsOrigins = process.env.CORS_ORIGIN?.split(',').map((o) => o.trim()).filter(Boolean);
app.use(
  cors({
    origin: corsOrigins?.length ? corsOrigins : true,
    credentials: true,
  }),
);
app.use(cookieParser());
app.use(express.json({ limit: '5mb' }));

// Disable browser caching for all API responses to ensure multi-tab/cross-origin sync
app.use((_, res, next) => {
  res.setHeader('Cache-Control', 'no-store');
  res.setHeader('Pragma', 'no-cache');
  res.setHeader('Expires', '0');
  next();
});

// ============================================================================
// PUBLIC ROUTES
// ============================================================================
app.get('/api/health', (_req, res, next) => void getHealth(_req, res).catch(next));
app.post('/api/auth/signup', (req, res, next) => void signup(req, res).catch(next));
app.post('/api/auth/login', (req, res, next) => void login(req, res).catch(next));
app.post('/api/auth/logout', (req, res, next) => void logout(req, res).catch(next));
app.get('/api/auth/me', requireAuth, (req, res, next) => void me(req, res).catch(next));

// ============================================================================
// SUPER ADMIN ROUTES
// ============================================================================
const superAdminGuards = [requireAuth, requireSuperAdmin] as const;
app.get('/api/super-admin/organizations', ...superAdminGuards, (req, res, next) => void listOrganizations(req, res).catch(next));
app.post('/api/super-admin/organizations', ...superAdminGuards, (req, res, next) => void createOrganization(req, res).catch(next));
app.patch('/api/super-admin/organizations/:id', ...superAdminGuards, (req, res, next) => void updateOrganization(req, res).catch(next));
app.post('/api/super-admin/organizations/:id/reset-password', ...superAdminGuards, (req, res, next) => void resetOrganizationPassword(req, res).catch(next));
app.delete('/api/super-admin/organizations/:id', ...superAdminGuards, (req, res, next) => void deleteOrganization(req, res).catch(next));

// ============================================================================
// ORGANIZATION-SCOPED ROUTES (requireAuth + requireOrg)
// ============================================================================
const orgGuards = [requireAuth, requireOrg] as const;

// Employees
app.get('/api/employees', ...orgGuards, (req, res, next) => void listEmployees(req, res).catch(next));
app.get('/api/employees/:id', ...orgGuards, (req, res, next) => void getEmployee(req, res).catch(next));
app.post('/api/employees', ...orgGuards, (req, res, next) => void createEmployee(req, res).catch(next));
app.put('/api/employees/:id', ...orgGuards, (req, res, next) => void updateEmployee(req, res).catch(next));
app.delete('/api/employees/:id', ...orgGuards, (req, res, next) => void deleteEmployee(req, res).catch(next));

// Attendance
app.get('/api/attendance', ...orgGuards, (req, res, next) => void listAttendance(req, res).catch(next));
app.get('/api/attendance/date', ...orgGuards, (req, res, next) => void getAttendanceByDate(req, res).catch(next));
app.get('/api/attendance/employee/:employeeId', ...orgGuards, (req, res, next) => void getAttendanceByEmployee(req, res).catch(next));
app.get('/api/attendance/:id', ...orgGuards, (req, res, next) => void getAttendanceRecord(req, res).catch(next));
app.post('/api/attendance', ...orgGuards, (req, res, next) => void upsertAttendance(req, res).catch(next));
app.post('/api/attendance/bulk', ...orgGuards, (req, res, next) => void bulkUpsertAttendance(req, res).catch(next));
app.delete('/api/attendance/:id', ...orgGuards, (req, res, next) => void deleteAttendanceRecord(req, res).catch(next));

// Advances
app.get('/api/advances', ...orgGuards, (req, res, next) => void listAdvances(req, res).catch(next));
app.get('/api/advances/:id', ...orgGuards, (req, res, next) => void getAdvance(req, res).catch(next));
app.post('/api/advances', ...orgGuards, (req, res, next) => void createAdvance(req, res).catch(next));
app.put('/api/advances/:id', ...orgGuards, (req, res, next) => void updateAdvance(req, res).catch(next));
app.put('/api/advances/:id/recovery', ...orgGuards, (req, res, next) => void updateAdvanceRecovery(req, res).catch(next));
app.delete('/api/advances/:id', ...orgGuards, (req, res, next) => void deleteAdvance(req, res).catch(next));

// Payroll
app.get('/api/payroll/adjustments', ...orgGuards, (req, res, next) => void listAdjustments(req, res).catch(next));
app.post('/api/payroll/adjustments', ...orgGuards, (req, res, next) => void upsertAdjustment(req, res).catch(next));
app.delete('/api/payroll/adjustments/:employeeId/:month', ...orgGuards, (req, res, next) => void deleteAdjustment(req, res).catch(next));
app.get('/api/payroll/months', ...orgGuards, (req, res, next) => void listPayrollMonths(req, res).catch(next));
app.get('/api/payroll/months/:month', ...orgGuards, (req, res, next) => void getPayrollMonth(req, res).catch(next));
app.post('/api/payroll/months/:month/finalize', ...orgGuards, (req, res, next) => void finalizePayrollMonth(req, res).catch(next));
app.post('/api/payroll/advances/update', ...orgGuards, (req, res, next) => void updateAdvancesFromPayroll(req, res).catch(next));

// Settings
app.get('/api/settings', ...orgGuards, (req, res, next) => void getSettings(req, res).catch(next));
app.put('/api/settings', ...orgGuards, (req, res, next) => void updateSettings(req, res).catch(next));

// Activities
app.get('/api/activities', ...orgGuards, (req, res, next) => void listActivities(req, res).catch(next));
app.post('/api/activities', ...orgGuards, (req, res, next) => void createActivity(req, res).catch(next));

// Organization Data Admin (reset / backup import — scoped to caller's org)
app.post('/api/admin/reset', ...orgGuards, (req, res, next) => void resetDatabase(req, res).catch(next));
app.post('/api/admin/import', ...orgGuards, (req, res, next) => void importBackup(req, res).catch(next));

// Error handler
app.use((err: unknown, _req: express.Request, res: express.Response, _next: express.NextFunction) => {
  if (err instanceof HttpError) {
    res.status(err.status).json({ error: err.message });
  } else {
    console.error(err);
    res.status(500).json({ error: 'Internal server error' });
  }
});

await initSchema();
const server = app.listen(config.port, '0.0.0.0', () => {
  console.log(`Server listening on http://0.0.0.0:${config.port}`);
});

function shutdown(): void {
  setTimeout(() => process.exit(1), 10_000).unref();
  server.close(() => {
    void pool.end().finally(() => process.exit(0));
  });
}
process.on('SIGTERM', shutdown);
process.on('SIGINT', shutdown);
