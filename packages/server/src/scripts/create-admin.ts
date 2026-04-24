import bcrypt from 'bcrypt';
import { randomUUID } from 'node:crypto';
import { PrismaClient } from '@prisma/client';

// Matches auth.service.ts SALT_ROUNDS for consistency with regular
// password changes. 12 is the project-wide cost.
const SALT_ROUNDS = 12;

async function main(): Promise<void> {
  const email = process.env.ADMIN_EMAIL;
  const password = process.env.ADMIN_PASSWORD;
  const tenantSlug = process.env.ADMIN_TENANT_SLUG ?? 'surgicalshoppe';
  const tenantName = process.env.ADMIN_TENANT_NAME ?? 'Surgical Shoppe';
  const adminName = process.env.ADMIN_NAME ?? 'Admin';

  if (!email || !password) {
    console.error('ADMIN_EMAIL and ADMIN_PASSWORD required.');
    process.exit(1);
  }
  if (password.length < 8) {
    console.error('ADMIN_PASSWORD must be >= 8 characters.');
    process.exit(1);
  }

  const prisma = new PrismaClient();
  try {
    // Tenant is upserted by slug — safe to re-run the script during
    // bootstrap retries without clobbering config / name drift.
    const tenant = await prisma.tenant.upsert({
      where: { slug: tenantSlug },
      create: {
        id: randomUUID(),
        slug: tenantSlug,
        name: tenantName,
      },
      update: {},
    });

    // Email is NOT globally unique — it's unique per tenant via the
    // @@unique([email, tenantId]) composite index. findUnique uses
    // the Prisma-generated `email_tenantId` accessor.
    const existing = await prisma.user.findUnique({
      where: { email_tenantId: { email, tenantId: tenant.id } },
    });
    if (existing) {
      console.log(`User already exists for tenant ${tenantSlug}: ${email} (skipping).`);
      return;
    }

    const hashedPassword = await bcrypt.hash(password, SALT_ROUNDS);
    await prisma.user.create({
      data: {
        id: randomUUID(),
        email,
        name: adminName,
        password: hashedPassword,
        role: 'owner',
        tenantId: tenant.id,
      },
    });

    console.log(`Admin created: ${email} (tenant: ${tenantSlug}, role: owner)`);
  } finally {
    await prisma.$disconnect();
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
