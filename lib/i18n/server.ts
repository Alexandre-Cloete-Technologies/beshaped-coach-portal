import { cookies } from "next/headers";
import { messages, type Locale, type Messages } from "./messages";

/** The portal language from the cookie, for server components and page titles. Client components use useLocale(). */
export async function serverLocale(): Promise<Locale> {
  return (await cookies()).get("beshaped-locale")?.value === "af" ? "af" : "en";
}

export async function serverMessages(): Promise<Messages> {
  return messages[await serverLocale()];
}
