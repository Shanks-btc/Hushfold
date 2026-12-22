import { redirect } from "next/navigation";

/** The explanation lives on the landing page now. */
export default function How() {
  redirect("/#sealed");
}
