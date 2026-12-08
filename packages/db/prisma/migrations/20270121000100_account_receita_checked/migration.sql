-- When the Receita base was last asked for an account's CNPJ.
ALTER TABLE "target_accounts" ADD COLUMN "receitaCheckedAt" TIMESTAMP(3);
