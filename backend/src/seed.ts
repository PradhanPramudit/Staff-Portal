import { pool } from './db.js';

async function seed() {
  const { rows } = await pool.query<{ count: number }>('SELECT count(*)::int AS count FROM employees');
  if ((rows[0]?.count ?? 0) > 0) {
    console.log('Database already has employees; skipping seed');
    await pool.end();
    return;
  }

  const now = new Date().toISOString();
  const employees = [
    {
      id: 'emp-1',
      fullName: 'Aarav Sharma',
      phone: '9841234567',
      department: 'Sales',
      role: 'Sales Officer',
      baseSalary: 3000000,
      joiningDate: '2026-01-01',
    },
    {
      id: 'emp-2',
      fullName: 'Sita Thapa',
      phone: '9851234568',
      department: 'Operations',
      role: 'Operations Manager',
      baseSalary: 4500000,
      joiningDate: '2025-11-15',
    },
    {
      id: 'emp-3',
      fullName: 'Rohan Gurung',
      phone: '9861234569',
      department: 'Sales',
      role: 'Sales Executive',
      baseSalary: 2500000,
      joiningDate: '2026-02-10',
    },
  ];

  for (const emp of employees) {
    await pool.query(
      `INSERT INTO employees (id, full_name, phone, department, role, base_salary, joining_date, status, created_at, updated_at)
       VALUES ($1, $2, $3, $4, $5, $6, $7, 'active', $8, $9)`,
      [emp.id, emp.fullName, emp.phone, emp.department, emp.role, emp.baseSalary, emp.joiningDate, now, now],
    );
  }

  // Sample attendance for November 2026 (a few days marked)
  await pool.query(
    `INSERT INTO attendance (employee_id, date, status, updated_at)
     VALUES
       ('emp-1', '2026-11-01', 'present', now()),
       ('emp-1', '2026-11-02', 'present', now()),
       ('emp-1', '2026-11-03', 'half_day', now()),
       ('emp-2', '2026-11-01', 'present', now()),
       ('emp-2', '2026-11-02', 'present', now()),
       ('emp-3', '2026-11-01', 'present', now())`,
  );

  // Sample advance
  await pool.query(
    `INSERT INTO advances (id, employee_id, date, amount, note, status, installments, recovery_start_month, recovered, created_at, updated_at)
     VALUES ('adv-1', 'emp-1', '2026-11-10', 1000000, 'Emergency advance', 'approved', 2, '2026-11', 0, $1, $2)`,
    [now, now],
  );

  console.log(`Seeded ${employees.length} employees, sample attendance, and 1 advance`);
  await pool.end();
}

seed().catch((err) => {
  console.error('Seed failed:', err);
  process.exit(1);
});
