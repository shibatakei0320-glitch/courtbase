-- SwingLab：LINE ログインのコードに PKCE の code_challenge（S256）を保存する
-- 既存の未使用コード（5分で切れる）は challenge がないため交換できない
ALTER TABLE "SwingAuthCode" ADD COLUMN "codeChallenge" TEXT;
