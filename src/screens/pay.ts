import { supabase } from "../integrations/supabase/client";
import {
  createAirwallexCheckout,
  getAirwallexCheckoutStatus,
  getCheckoutTerms,
} from "../billing.functions";

export function wirePay(root: HTMLElement, navigate: (path: string) => void) {
  const button = root.querySelector<HTMLButtonElement>("[data-pay-action]");
  const status = root.querySelector<HTMLElement>("[data-pay-status]");
  const terms = root.querySelector<HTMLElement>("[data-pay-terms]");
  if (!button || !status || !terms) return;
  let current = true;
  let trial = false;
  let action: () => Promise<void> = initialize;

  async function initialize() {
    const { data } = await supabase.auth.getSession();
    const quote = data.session ? await getCheckoutTerms() : ({ status: "sign_in" } as const);
    if (!current) return;
    if (quote.status === "sign_in") {
      button!.textContent = "Sign in to subscribe";
      action = async () => navigate("/sign-in");
      return;
    }
    if (quote.status === "existing") {
      status!.textContent = "You already have an Aura Pro subscription.";
      button!.textContent = "View profile";
      action = async () => navigate("/profile");
      return;
    }
    trial = quote.trial;
    terms!.textContent = trial
      ? "USD $0 today, then USD $19.99 per month after your 30-day trial."
      : "USD $19.99 today, then USD $19.99 per month. Your free trial has already been used.";
    button!.textContent = "Subscribe";
    action = startCheckout;
  }

  async function startCheckout() {
    status!.textContent = "Opening Airwallex checkout...";
    const result = await createAirwallexCheckout({ data: trial });
    if (!current) return;
    if (result.status === "redirect") {
      window.location.assign(result.url);
      return;
    }
    if (result.status === "pending") {
      await confirm(result.id);
      return;
    }
    if (result.status === "terms_changed") {
      status!.textContent = "Your offer has changed. Review the updated terms before continuing.";
    } else {
      status!.textContent = "A subscription already exists. Check your package in Profile.";
    }
    await initialize();
  }

  async function confirm(id: string) {
    status!.textContent = "Confirming your subscription...";
    button!.textContent = "Check subscription status";
    action = () => confirm(id);
    const result = await getAirwallexCheckoutStatus({ data: id });
    if (!current) return;
    if (result === "confirmed") {
      navigate("/today");
    } else if (result === "pending") {
      status!.textContent = "Airwallex is still confirming your subscription. Check again shortly.";
    } else {
      status!.textContent = "This checkout is unavailable.";
      await initialize();
    }
  }

  async function run(task: () => Promise<void>) {
    button!.disabled = true;
    try {
      await task();
    } catch {
      if (current) status!.textContent = "Billing is temporarily unavailable. Please try again.";
    } finally {
      if (current) button!.disabled = false;
    }
  }

  const onClick = () => void run(action);
  button.addEventListener("click", onClick);
  const returned = new URLSearchParams(window.location.search).get("checkout");
  void run(returned ? () => confirm(returned) : initialize);
  return () => {
    current = false;
    button.removeEventListener("click", onClick);
  };
}
