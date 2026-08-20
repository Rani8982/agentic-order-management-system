/**
 * Seeds a demo-ready SmartCart database.
 *
 * Safe to run repeatedly: every write is an upsert keyed on a natural key
 * (email / SKU), so `npm run db:seed` on an existing database refreshes the
 * catalog without duplicating anything. Demo orders are only created when the
 * customer has none, so re-seeding never inflates the order history.
 */
import { PrismaClient, Prisma } from '@prisma/client';
import bcrypt from 'bcryptjs';

const prisma = new PrismaClient();

const SALT_ROUNDS = 10;

interface SeedProduct {
  sku: string;
  name: string;
  category: string;
  price: number;
  stock: number;
  description: string;
}

const PRODUCTS: SeedProduct[] = [
  // ── Personal Care ──────────────────────────────────────────
  {
    sku: 'PC-SHMP-001',
    name: 'Citrus Grove Shampoo 500ml',
    category: 'Personal Care',
    price: 6.49,
    stock: 120,
    description: 'Gentle daily shampoo with citrus extract for normal to oily hair.',
  },
  {
    sku: 'PC-COND-002',
    name: 'Citrus Grove Conditioner 500ml',
    category: 'Personal Care',
    price: 6.99,
    stock: 96,
    description: 'Lightweight conditioner that detangles without weighing hair down.',
  },
  {
    sku: 'PC-SOAP-003',
    name: 'Oatmeal Bar Soap 4-Pack',
    category: 'Personal Care',
    price: 4.25,
    stock: 210,
    description: 'Fragrance-free oatmeal soap for sensitive skin. Four 100g bars.',
  },
  {
    sku: 'PC-TPST-004',
    name: 'Fresh Mint Toothpaste 120g',
    category: 'Personal Care',
    price: 3.15,
    stock: 8,
    description: 'Fluoride toothpaste with a clean mint finish.',
  },
  {
    sku: 'PC-DEOD-005',
    name: 'Cedar Roll-On Deodorant',
    category: 'Personal Care',
    price: 4.75,
    stock: 64,
    description: 'Aluminium-free roll-on with a warm cedar scent. 48-hour protection.',
  },
  {
    sku: 'PC-LOTN-006',
    name: 'Shea Body Lotion 400ml',
    category: 'Personal Care',
    price: 8.99,
    stock: 45,
    description: 'Rich shea butter lotion that absorbs without a greasy finish.',
  },

  // ── Household ──────────────────────────────────────────────
  {
    sku: 'HH-DISH-101',
    name: 'Lemon Dish Soap 750ml',
    category: 'Household',
    price: 3.89,
    stock: 150,
    description: 'Concentrated dish liquid that cuts grease in cold water.',
  },
  {
    sku: 'HH-LAUN-102',
    name: 'Free & Clear Laundry Detergent 2L',
    category: 'Household',
    price: 12.49,
    stock: 72,
    description: 'Dye-free, perfume-free detergent. 40 washes per bottle.',
  },
  {
    sku: 'HH-PPTW-103',
    name: 'Kitchen Paper Towels 6-Roll',
    category: 'Household',
    price: 7.99,
    stock: 88,
    description: 'Two-ply absorbent towels with a quick-tear perforation.',
  },
  {
    sku: 'HH-TRSH-104',
    name: 'Tall Kitchen Bags 50-Count',
    category: 'Household',
    price: 9.25,
    stock: 5,
    description: 'Heavy-duty 13-gallon drawstring bags with a leak guard.',
  },
  {
    sku: 'HH-SPNG-105',
    name: 'Scrub Sponges 6-Pack',
    category: 'Household',
    price: 4.49,
    stock: 130,
    description: 'Non-scratch scouring sponges safe on non-stick cookware.',
  },
  {
    sku: 'HH-CLNR-106',
    name: 'All-Purpose Cleaner Spray 1L',
    category: 'Household',
    price: 5.29,
    stock: 0,
    description: 'Streak-free multi-surface spray for counters, glass and tile.',
  },

  // ── Beverages ──────────────────────────────────────────────
  {
    sku: 'BV-COFF-201',
    name: 'Dark Roast Ground Coffee 1kg',
    category: 'Beverages',
    price: 18.99,
    stock: 54,
    description: 'Full-bodied dark roast with cocoa and toasted nut notes.',
  },
  {
    sku: 'BV-TEAB-202',
    name: 'English Breakfast Tea 100 Bags',
    category: 'Beverages',
    price: 6.75,
    stock: 92,
    description: 'Robust blended black tea, perfect with milk.',
  },
  {
    sku: 'BV-WATR-203',
    name: 'Sparkling Water 12-Pack',
    category: 'Beverages',
    price: 8.49,
    stock: 140,
    description: 'Unsweetened sparkling mineral water in 330ml cans.',
  },
  {
    sku: 'BV-JUIC-204',
    name: 'Orange Juice 1.5L',
    category: 'Beverages',
    price: 4.35,
    stock: 38,
    description: 'Not-from-concentrate orange juice with no added sugar.',
  },
  {
    sku: 'BV-COLA-205',
    name: 'Cola 2L',
    category: 'Beverages',
    price: 2.65,
    stock: 175,
    description: 'Classic cola in a resealable 2-litre bottle.',
  },

  // ── Pantry & Snacks ────────────────────────────────────────
  {
    sku: 'SN-PSTA-301',
    name: 'Bronze-Cut Spaghetti 500g',
    category: 'Pantry',
    price: 2.19,
    stock: 200,
    description: 'Bronze-die spaghetti with a rough texture that holds sauce.',
  },
  {
    sku: 'SN-RICE-302',
    name: 'Basmati Rice 5kg',
    category: 'Pantry',
    price: 14.99,
    stock: 41,
    description: 'Aged long-grain basmati with a delicate aroma.',
  },
  {
    sku: 'SN-OLIV-303',
    name: 'Extra Virgin Olive Oil 750ml',
    category: 'Pantry',
    price: 11.49,
    stock: 63,
    description: 'Cold-pressed olive oil, first harvest, peppery finish.',
  },
  {
    sku: 'SN-CHIP-304',
    name: 'Sea Salt Kettle Chips 150g',
    category: 'Snacks',
    price: 3.29,
    stock: 118,
    description: 'Thick-cut kettle chips with flaked sea salt.',
  },
  {
    sku: 'SN-CHOC-305',
    name: 'Dark Chocolate 70% 100g',
    category: 'Snacks',
    price: 3.85,
    stock: 9,
    description: 'Single-origin 70% cocoa bar with a clean snap.',
  },
  {
    sku: 'SN-NUTS-306',
    name: 'Roasted Mixed Nuts 500g',
    category: 'Snacks',
    price: 9.99,
    stock: 47,
    description: 'Almonds, cashews and pecans, dry-roasted and lightly salted.',
  },

  // ── Electronics ────────────────────────────────────────────
  {
    sku: 'EL-BATT-401',
    name: 'AA Batteries 16-Pack',
    category: 'Electronics',
    price: 13.49,
    stock: 76,
    description: 'Long-life alkaline AA cells with a 10-year shelf life.',
  },
  {
    sku: 'EL-CABL-402',
    name: 'USB-C Braided Cable 2m',
    category: 'Electronics',
    price: 10.99,
    stock: 84,
    description: 'Braided USB-C to USB-C cable supporting 100W charging.',
  },
  {
    sku: 'EL-BULB-403',
    name: 'LED Bulb Warm White 4-Pack',
    category: 'Electronics',
    price: 12.25,
    stock: 52,
    description: '9W A19 LED bulbs, 2700K warm white, dimmable.',
  },
  {
    sku: 'EL-HDPH-404',
    name: 'Wireless Earbuds',
    category: 'Electronics',
    price: 39.99,
    stock: 23,
    description: 'Bluetooth 5.3 earbuds with 24-hour case battery life.',
  },
  {
    sku: 'EL-PWRB-405',
    name: 'Power Bank 10000mAh',
    category: 'Electronics',
    price: 24.99,
    stock: 31,
    description: 'Slim 10000mAh power bank with USB-C in/out and pass-through charging.',
  },

  // ── Stationery ─────────────────────────────────────────────
  {
    sku: 'ST-NTBK-501',
    name: 'A5 Dotted Notebook',
    category: 'Stationery',
    price: 7.49,
    stock: 105,
    description: '160-page dotted notebook with a lay-flat binding.',
  },
  {
    sku: 'ST-PENS-502',
    name: 'Gel Pens 10-Pack Black',
    category: 'Stationery',
    price: 5.99,
    stock: 143,
    description: 'Quick-drying 0.5mm gel pens, smudge-resistant.',
  },
  {
    sku: 'ST-STCK-503',
    name: 'Sticky Notes 12-Pad Assorted',
    category: 'Stationery',
    price: 6.25,
    stock: 67,
    description: 'Assorted-colour 76x76mm sticky notes, 100 sheets per pad.',
  },

  // ── Pet Supplies ───────────────────────────────────────────
  {
    sku: 'PT-DOGF-601',
    name: 'Adult Dog Food Chicken 5kg',
    category: 'Pet Supplies',
    price: 22.99,
    stock: 29,
    description: 'Complete dry food for adult dogs with chicken as the first ingredient.',
  },
  {
    sku: 'PT-CATL-602',
    name: 'Clumping Cat Litter 10L',
    category: 'Pet Supplies',
    price: 11.75,
    stock: 7,
    description: 'Low-dust clumping clay litter with odour control.',
  },
  {
    sku: 'PT-TRET-603',
    name: 'Dental Dog Treats 30-Pack',
    category: 'Pet Supplies',
    price: 8.49,
    stock: 58,
    description: 'Textured dental chews that help reduce plaque build-up.',
  },
];

function imageFor(product: SeedProduct): string {
  // Deterministic placeholder art — no broken images, no external asset repo.
  const label = encodeURIComponent(product.name.split(' ').slice(0, 3).join(' '));
  return `https://placehold.co/600x600/e2e8f0/1e293b?text=${label}`;
}

async function seedUsers() {
  const [adminHash, customerHash] = await Promise.all([
    bcrypt.hash('Admin123!', SALT_ROUNDS),
    bcrypt.hash('Demo123!', SALT_ROUNDS),
  ]);

  const admin = await prisma.user.upsert({
    where: { email: 'admin@smartcart.dev' },
    update: { role: 'ADMIN', name: 'Avery Stone', passwordHash: adminHash },
    create: {
      email: 'admin@smartcart.dev',
      name: 'Avery Stone',
      passwordHash: adminHash,
      role: 'ADMIN',
    },
  });

  const customer = await prisma.user.upsert({
    where: { email: 'demo@smartcart.dev' },
    update: { name: 'Jordan Reyes', passwordHash: customerHash },
    create: {
      email: 'demo@smartcart.dev',
      name: 'Jordan Reyes',
      passwordHash: customerHash,
      role: 'CUSTOMER',
    },
  });

  const second = await prisma.user.upsert({
    where: { email: 'sam@smartcart.dev' },
    update: { name: 'Sam Okafor', passwordHash: customerHash },
    create: {
      email: 'sam@smartcart.dev',
      name: 'Sam Okafor',
      passwordHash: customerHash,
      role: 'CUSTOMER',
    },
  });

  return { admin, customer, second };
}

async function seedProducts() {
  for (const product of PRODUCTS) {
    await prisma.product.upsert({
      where: { sku: product.sku },
      update: {
        name: product.name,
        category: product.category,
        price: new Prisma.Decimal(product.price),
        stock: product.stock,
        description: product.description,
        imageUrl: imageFor(product),
        isActive: true,
      },
      create: {
        sku: product.sku,
        name: product.name,
        category: product.category,
        price: new Prisma.Decimal(product.price),
        stock: product.stock,
        description: product.description,
        imageUrl: imageFor(product),
      },
    });
  }
}

/**
 * Builds one order directly (rather than through the order service) so the
 * seed can backdate it and set a status other than PENDING.
 */
async function createDemoOrder(
  userId: string,
  orderNumber: string,
  status: 'DELIVERED' | 'SHIPPED' | 'PENDING',
  skus: { sku: string; quantity: number }[],
  daysAgo: number,
) {
  const products = await prisma.product.findMany({
    where: { sku: { in: skus.map((s) => s.sku) } },
  });

  const lines = skus
    .map((line) => {
      const product = products.find((p) => p.sku === line.sku);
      if (!product) return null;
      return {
        product,
        quantity: line.quantity,
        lineTotal: product.price.mul(line.quantity),
      };
    })
    .filter((line): line is NonNullable<typeof line> => line !== null);

  if (lines.length === 0) return;

  const total = lines.reduce((sum, line) => sum.add(line.lineTotal), new Prisma.Decimal(0));
  const placedAt = new Date(Date.now() - daysAgo * 24 * 60 * 60 * 1000);

  const history: {
    fromStatus: 'PENDING' | 'CONFIRMED' | 'PACKED' | 'SHIPPED' | null;
    toStatus: 'PENDING' | 'CONFIRMED' | 'PACKED' | 'SHIPPED' | 'DELIVERED';
  }[] =
    status === 'DELIVERED'
      ? [
          { fromStatus: null, toStatus: 'PENDING' },
          { fromStatus: 'PENDING', toStatus: 'CONFIRMED' },
          { fromStatus: 'CONFIRMED', toStatus: 'PACKED' },
          { fromStatus: 'PACKED', toStatus: 'SHIPPED' },
          { fromStatus: 'SHIPPED', toStatus: 'DELIVERED' },
        ]
      : status === 'SHIPPED'
        ? [
            { fromStatus: null, toStatus: 'PENDING' },
            { fromStatus: 'PENDING', toStatus: 'CONFIRMED' },
            { fromStatus: 'CONFIRMED', toStatus: 'PACKED' },
            { fromStatus: 'PACKED', toStatus: 'SHIPPED' },
          ]
        : [{ fromStatus: null, toStatus: 'PENDING' }];

  await prisma.order.create({
    data: {
      orderNumber,
      userId,
      status,
      channel: 'WEB',
      totalAmount: total,
      shippingAddress: '42 Maple Street, Springfield, IL 62704',
      createdAt: placedAt,
      items: {
        create: lines.map((line) => ({
          productId: line.product.id,
          quantity: line.quantity,
          unitPrice: line.product.price,
          lineTotal: line.lineTotal,
        })),
      },
      statusHistory: {
        create: history.map((event, index) => ({
          fromStatus: event.fromStatus,
          toStatus: event.toStatus,
          note: 'Seeded demo data',
          createdAt: new Date(placedAt.getTime() + index * 6 * 60 * 60 * 1000),
        })),
      },
    },
  });
}

async function seedOrders(customerId: string, secondId: string) {
  const existing = await prisma.order.count();
  if (existing > 0) {
    console.log('  orders     · skipped (order history already present)');
    return;
  }

  await createDemoOrder(
    customerId,
    'SC-260801-D3LV01',
    'DELIVERED',
    [
      { sku: 'BV-COFF-201', quantity: 1 },
      { sku: 'PC-SHMP-001', quantity: 2 },
    ],
    19,
  );

  await createDemoOrder(
    customerId,
    'SC-260812-SHP002',
    'SHIPPED',
    [
      { sku: 'HH-LAUN-102', quantity: 1 },
      { sku: 'HH-PPTW-103', quantity: 2 },
      { sku: 'SN-CHIP-304', quantity: 3 },
    ],
    8,
  );

  await createDemoOrder(
    secondId,
    'SC-260818-PND003',
    'PENDING',
    [{ sku: 'EL-HDPH-404', quantity: 1 }],
    2,
  );

  console.log('  orders     · 3 demo orders created');
}

async function main() {
  console.log('\nSeeding SmartCart…\n');

  const { customer, second } = await seedUsers();
  console.log('  users      · admin@smartcart.dev, demo@smartcart.dev, sam@smartcart.dev');

  await seedProducts();
  console.log(`  products   · ${PRODUCTS.length} products upserted`);

  await seedOrders(customer.id, second.id);

  console.log('\nDone. Sign in with:');
  console.log('  Admin     admin@smartcart.dev / Admin123!');
  console.log('  Customer  demo@smartcart.dev  / Demo123!\n');
}

main()
  .catch((error) => {
    console.error('\nSeed failed:', error);
    process.exit(1);
  })
  .finally(() => {
    void prisma.$disconnect();
  });
