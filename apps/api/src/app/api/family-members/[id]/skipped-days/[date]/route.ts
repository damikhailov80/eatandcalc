import { prisma } from '@eatandcalc/db';
import { ApiErrors, FamilyMemberResponseSchema, ISODateSchema } from '@eatandcalc/shared';

import { dbDate } from '@/lib/cooking';
import { familyMemberDto, findFamilyMember } from '@/lib/family';
import { HttpError, withUser } from '@/lib/session';

type Ctx = { params: Promise<{ id: string; date: string }> };

async function target(householdId: string, params: Ctx['params']) {
  const { id, date } = await params;
  const parsed = ISODateSchema.safeParse(date);
  if (!parsed.success) throw new HttpError(400, ApiErrors.validation);
  await findFamilyMember(householdId, id);
  return { id, date: dbDate(parsed.data) };
}

/** Leaves the member's `date` out of stats (idempotent). */
export const PUT = withUser<Ctx>(async (_request, me, { params }) => {
  const { id, date } = await target(me.householdId, params);
  await prisma.memberSkipDay.upsert({
    where: { memberId_date: { memberId: id, date } },
    create: { memberId: id, date },
    update: {},
  });
  return Response.json(FamilyMemberResponseSchema.parse({ member: await familyMemberDto(me.householdId, id) }));
});

/** Counts the member's `date` in stats again (idempotent). */
export const DELETE = withUser<Ctx>(async (_request, me, { params }) => {
  const { id, date } = await target(me.householdId, params);
  await prisma.memberSkipDay.deleteMany({ where: { memberId: id, date } });
  return Response.json(FamilyMemberResponseSchema.parse({ member: await familyMemberDto(me.householdId, id) }));
});
