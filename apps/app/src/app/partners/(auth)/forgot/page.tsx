import { ForgotForm } from "../auth-forms"
import { PartnerAuthFrame } from "../shell"

export default async function PartnerForgotPage() {
  return (
    <PartnerAuthFrame>
      <ForgotForm />
    </PartnerAuthFrame>
  )
}
