import { router } from "expo-router";

import { manage, sync } from "../../lib/runtime";
import { Banner, Screen } from "../../ui/kit";
import { useActsAsSelf, useBusiness, useStepUp } from "../../ui/manage";
import { ChoosePin } from "../../ui/pin";
import { toast } from "../../ui/toast";

/**
 * UI-SPEC 4.1 item 25, again: the person signed in changes their own PIN.
 * The server asks for a fresh code first, and the screen is only for them:
 * a colleague who took the phone over by PIN changes nobody's.
 */
export default function ChangePin() {
  const business = useBusiness();
  const self = useActsAsSelf();
  const stepUp = useStepUp();
  return (
    <Screen
      title="Change my PIN"
      onBack={() => {
        router.back();
      }}
    >
      {!self ? (
        <Banner
          tone="info"
          text="Only the person signed in on this phone can change their PIN here. Sign in on your own phone to change yours."
        />
      ) : (
        (stepUp.prompt ?? (
          <ChoosePin
            submitLabel="Save new PIN"
            onChosen={async (pin) => {
              if (!business) return;
              await stepUp.run(async () => {
                await manage.setPin(business.businessId, pin);
                // The phone checks PINs from its own copy, which a sync refreshes.
                await sync();
                toast("Your PIN is changed.");
                router.back();
              });
            }}
          />
        ))
      )}
    </Screen>
  );
}
