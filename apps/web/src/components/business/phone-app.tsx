"use client";

import { ChangeError, ListState } from "@/components/business/shared";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import {
  useAppSettingsQuery,
  useSaveAppSettingsMutation,
} from "@/redux/business-api";

/** What the owner lets the Omari app show on everyone's phones. */
export function PhoneApp({ businessId }: { businessId: string }) {
  const settings = useAppSettingsQuery(businessId);
  const [save, saving] = useSaveAppSettingsMutation();
  return (
    <section className="grid gap-4">
      <h1 className="sr-only">Phone app</h1>
      <ListState
        error={settings.error}
        loading={settings.isLoading}
        onRetry={() => void settings.refetch()}
      />
      <ChangeError error={saving.error} />
      {settings.data ? (
        <div className="panel flex max-w-2xl items-start justify-between gap-4">
          <div className="grid min-w-0 gap-1">
            <Label htmlFor="stock-tools" className="type-section-title">
              Stock work in the app
            </Label>
            <p id="stock-tools-help" className="type-help">
              Shows receiving, adjusting, transfers, stocktakes and expiry on
              the phone. Off, the phone only lists what is left. You can always
              do all of it here.
            </p>
          </div>
          <Switch
            id="stock-tools"
            aria-describedby="stock-tools-help"
            checked={settings.data.stockTools}
            disabled={saving.isLoading}
            onCheckedChange={(stockTools) => {
              void save({ businessId, settings: { stockTools } });
            }}
          />
        </div>
      ) : null}
    </section>
  );
}
