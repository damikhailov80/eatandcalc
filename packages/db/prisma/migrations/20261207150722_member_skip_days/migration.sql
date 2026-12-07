-- CreateTable
CREATE TABLE "member_skip_day" (
    "member_id" TEXT NOT NULL,
    "date" DATE NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "member_skip_day_pkey" PRIMARY KEY ("member_id","date")
);

-- AddForeignKey
ALTER TABLE "member_skip_day" ADD CONSTRAINT "member_skip_day_member_id_fkey" FOREIGN KEY ("member_id") REFERENCES "family_member"("id") ON DELETE CASCADE ON UPDATE CASCADE;
