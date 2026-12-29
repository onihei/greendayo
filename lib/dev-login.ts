import { GithubAuthProvider, signInWithCredential, type Auth } from "firebase/auth";

/** エミュレータで動かすときだけ。`await __login("きぬ")` か、アドレスの ?as=きぬ で、その名前の (GitHub で入った) 会員になる */
export function installDevLogin(auth: Auth): void {
  const login = async (name: string) => {
    const sub = [...name].map((c) => c.codePointAt(0)!.toString(16)).join("");
    const token = JSON.stringify({ sub, email: `${sub}@example.com`, email_verified: true, name });
    return (await signInWithCredential(auth, GithubAuthProvider.credential(token))).user.uid;
  };
  const as = new URLSearchParams(location.search).get("as");
  if (as) void login(as);
  Object.assign(window, {
    __login: login,
    __logout: () => auth.signOut(),
    __uid: () => auth.currentUser?.uid ?? null,
  });
}
