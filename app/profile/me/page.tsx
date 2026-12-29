import { MyProfile } from "@/components/profile/my-profile";

export const metadata = { title: "プロフィール" };

/** まだログインしていない人のプロフィール帳。会員は自分のページへ送る */
export default function MePage() {
  return <MyProfile start={false} />;
}
