import { router } from "expo-router";

import { manage, sync } from "../../lib/runtime";
import { useBusiness } from "../../ui/manage";
import { Screen } from "../../ui/kit";
import { ChoosePin } from "../../ui/pin";
import { toast } from "../../ui/toast";

/** UI-SPEC 4.1 item 25, again: a member changes their own PIN. */
export default function ChangePin() {
  const business = useBusiness();
  return (
    <Screen
      title="Change my PIN"
      onBack={() => {
        router.back();
      }}
    >
      <ChoosePin
        submitLabel="Save new PIN"
        onChosen={async (pin) => {
          if (!business) return;
          await manage.setPin(business.businessId, pin);
          // The phone checks PINs from its own copy, which a sync refreshes.
          await sync();
          toast("Your PIN is changed.");
          router.back();
        }}
      />
    </Screen>
  );
}
