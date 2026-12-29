import { ProfileView } from "@/components/profile/profile-view";

export const metadata = { title: "プロフィール" };

export default async function ProfilePage({ params }: { params: Promise<{ userId: string }> }) {
  const { userId } = await params;
  return <ProfileView userId={userId} />;
}
