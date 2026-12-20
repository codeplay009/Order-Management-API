const bcrypt = require('bcryptjs');
const { getClient, closePool } = require('./index');

const SEED_IDS = {
  orgs: {
    acme: '11111111-1111-4111-8111-111111111101',
    globex: '22222222-2222-4222-8222-222222222202',
  },
  users: {
    acmeAdmin: '11111111-1111-4111-8111-111111111201',
    acmeViewer: '11111111-1111-4111-8111-111111111202',
    globexAdmin: '22222222-2222-4222-8222-222222222201',
    globexViewer: '22222222-2222-4222-8222-222222222202',
  },
  customers: {
    acme1: '11111111-1111-4111-8111-111111111301',
    acme2: '11111111-1111-4111-8111-111111111302',
    globex1: '22222222-2222-4222-8222-222222222301',
    globex2: '22222222-2222-4222-8222-222222222302',
  },
  orders: {
    acme1: '11111111-1111-4111-8111-111111111401',
    acme2: '11111111-1111-4111-8111-111111111402',
    globex1: '22222222-2222-4222-8222-222222222401',
  },
  orderItems: {
    acme1a: '11111111-1111-4111-8111-111111111501',
    acme1b: '11111111-1111-4111-8111-111111111502',
    acme2a: '11111111-1111-4111-8111-111111111503',
    globex1a: '22222222-2222-4222-8222-222222222501',
    globex1b: '22222222-2222-4222-8222-222222222502',
  },
};

async function seedDatabase() {
  const client = await getClient();
  const passwordHash = await bcrypt.hash(
    process.env.SEED_PASSWORD || 'Password123!',
    10
  );

  try {
    await client.query('BEGIN');

    // 1. Organisations
    await client.query(
      `INSERT INTO organisations (id, name)
       VALUES ($1, $2), ($3, $4)
       ON CONFLICT (id) DO NOTHING`,
      [SEED_IDS.orgs.acme, 'Acme Corp', SEED_IDS.orgs.globex, 'Globex Ltd']
    );

    // 2. Users (1 ADMIN + 1 VIEWER per organisation)
    const users = [
      [SEED_IDS.users.acmeAdmin, SEED_IDS.orgs.acme, 'admin@acme.test', passwordHash, 'ADMIN'],
      [SEED_IDS.users.acmeViewer, SEED_IDS.orgs.acme, 'viewer@acme.test', passwordHash, 'VIEWER'],
      [SEED_IDS.users.globexAdmin, SEED_IDS.orgs.globex, 'admin@globex.test', passwordHash, 'ADMIN'],
      [SEED_IDS.users.globexViewer, SEED_IDS.orgs.globex, 'viewer@globex.test', passwordHash, 'VIEWER'],
    ];

    for (const user of users) {
      await client.query(
        `INSERT INTO users (id, organisation_id, email, password_hash, role)
         VALUES ($1, $2, $3, $4, $5)
         ON CONFLICT (id) DO NOTHING`,
        user
      );
    }

    // 3. Customers
    const customers = [
      [SEED_IDS.customers.acme1, SEED_IDS.orgs.acme, 'Alice Johnson', 'alice@client-acme.test', '+1-555-0101'],
      [SEED_IDS.customers.acme2, SEED_IDS.orgs.acme, 'Bob Smith', 'bob@client-acme.test', '+1-555-0102'],
      [SEED_IDS.customers.globex1, SEED_IDS.orgs.globex, 'Carol White', 'carol@client-globex.test', '+1-555-0201'],
      [SEED_IDS.customers.globex2, SEED_IDS.orgs.globex, 'David Brown', 'david@client-globex.test', '+1-555-0202'],
    ];

    for (const customer of customers) {
      await client.query(
        `INSERT INTO customers (id, organisation_id, name, email, phone)
         VALUES ($1, $2, $3, $4, $5)
         ON CONFLICT (id) DO NOTHING`,
        customer
      );
    }

    // 4. Orders
    const orders = [
      [SEED_IDS.orders.acme1, SEED_IDS.orgs.acme, SEED_IDS.customers.acme1, SEED_IDS.users.acmeAdmin, 'CONFIRMED', '149.97'],
      [SEED_IDS.orders.acme2, SEED_IDS.orgs.acme, SEED_IDS.customers.acme2, SEED_IDS.users.acmeAdmin, 'DRAFT', '75.00'],
      [SEED_IDS.orders.globex1, SEED_IDS.orgs.globex, SEED_IDS.customers.globex1, SEED_IDS.users.globexAdmin, 'SHIPPED', '260.00'],
    ];

    for (const order of orders) {
      await client.query(
        `INSERT INTO orders (id, organisation_id, customer_id, created_by, status, total_amount)
         VALUES ($1, $2, $3, $4, $5, $6)
         ON CONFLICT (id) DO NOTHING`,
        order
      );
    }

    // 5. Order Items
    const orderItems = [
      [SEED_IDS.orderItems.acme1a, SEED_IDS.orgs.acme, SEED_IDS.orders.acme1, 'Wireless Mouse', 2, '24.99', '49.98'],
      [SEED_IDS.orderItems.acme1b, SEED_IDS.orgs.acme, SEED_IDS.orders.acme1, 'Mechanical Keyboard', 1, '99.99', '99.99'],
      [SEED_IDS.orderItems.acme2a, SEED_IDS.orgs.acme, SEED_IDS.orders.acme2, 'USB-C Hub', 3, '25.00', '75.00'],
      [SEED_IDS.orderItems.globex1a, SEED_IDS.orgs.globex, SEED_IDS.orders.globex1, '27-inch Monitor', 1, '220.00', '220.00'],
      [SEED_IDS.orderItems.globex1b, SEED_IDS.orgs.globex, SEED_IDS.orders.globex1, 'HDMI Cable', 2, '20.00', '40.00'],
    ];

    for (const item of orderItems) {
      await client.query(
        `INSERT INTO order_items (id, organisation_id, order_id, product_name, quantity, unit_price, line_total)
         VALUES ($1, $2, $3, $4, $5, $6, $7)
         ON CONFLICT (id) DO NOTHING`,
        item
      );
    }

    await client.query('COMMIT');
    console.log('Seed data applied successfully.');
  } catch (err) {
    await client.query('ROLLBACK');
    throw err;
  } finally {
    client.release();
  }
}

if (require.main === module) {
  seedDatabase()
    .then(() => closePool())
    .catch(async (err) => {
      console.error('Seeding failed:', err);
      await closePool();
      process.exit(1);
    });
}

module.exports = { seedDatabase };
