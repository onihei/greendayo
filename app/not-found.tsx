import Link from "next/link";
import { Notice } from "@/components/shell/notice";

export const metadata = { title: "ページがありません" };

export default function NotFound() {
  return (
    <Notice title="このページは、ありません" text="消されたか、アドレスがちがうようです。黒板からさがしてみてください。">
      <Link href="/" className="btn btn-dark btn-big">黒板へ</Link>
    </Notice>
  );
}
