-- AlterTable
ALTER TABLE "Setting" ADD COLUMN     "lineLoginChannelId" TEXT,
ADD COLUMN     "lineLoginSecret" TEXT,
ADD COLUMN     "lineMessagingSecret" TEXT,
ADD COLUMN     "lineMessagingToken" TEXT;

