import { Desk } from "@/components/messenger/desk";

export const metadata = { title: "手紙を書く" };

export default async function NewLetterPage({ params }: { params: Promise<{ userId: string }> }) {
  const { userId } = await params;
  return <Desk to={userId} />;
}
