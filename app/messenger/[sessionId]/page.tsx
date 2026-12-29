import { Desk } from "@/components/messenger/desk";

export const metadata = { title: "手紙" };

export default async function SessionPage({ params }: { params: Promise<{ sessionId: string }> }) {
  const { sessionId } = await params;
  return <Desk sessionId={sessionId} />;
}
