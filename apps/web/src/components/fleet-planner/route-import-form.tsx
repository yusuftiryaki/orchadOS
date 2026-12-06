"use client";

import { useState } from "react";
import { importTransitRouteAction } from "@/app/operasyon/plan/ag/actions";
import { ActionForm } from "@/components/back-office/action-form";
import { Field } from "@/components/operations/field";
import ops from "@/components/operations/operations.module.css";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/field";
import { stationNetworkText } from "@/lib/i18n/messages/station-network";

const T = stationNetworkText.importForm;

// GeoJSON import of a taught route: pasted, or read from a chosen file into
// the same text field (the action parses it; the file never leaves as such).
export function RouteImportForm({ orgId }: { orgId: string }) {
  const [text, setText] = useState("");
  return (
    <ActionForm action={importTransitRouteAction} testId="network-import-form">
      <input type="hidden" name="org_id" value={orgId} />
      <Field label={T.file} optional>
        <input
          id="network-import-file"
          type="file"
          accept=".json,.geojson,application/json,application/geo+json"
          onChange={async (e) => {
            const file = e.currentTarget.files?.[0];
            if (file) setText(await file.text());
          }}
        />
      </Field>
      <Field label={T.text} wide>
        <textarea
          id="network-import-text"
          name="geojson"
          rows={5}
          value={text}
          onChange={(e) => setText(e.currentTarget.value)}
          required
        />
      </Field>
      <Field label={T.route} hint={T.routeHint} optional>
        <input id="network-import-route" name="route_name" maxLength={80} />
      </Field>
      <Checkbox
        id="network-import-bidirectional"
        name="bidirectional"
        label={T.bidirectional}
        defaultChecked
      />
      <div className={ops.actions}>
        <Button type="submit" variant="secondary">
          {T.submit}
        </Button>
      </div>
    </ActionForm>
  );
}
