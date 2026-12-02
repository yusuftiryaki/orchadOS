"use client";

import QRCode from "qrcode";
import { useState, useTransition } from "react";
import { Alert } from "@/components/ui/alert";
import { Button, buttonClass } from "@/components/ui/button";
import { Panel } from "@/components/ui/panel";
import { formatDate } from "@/lib/i18n";
import { pruningLinkCardText as T, pruningLinkText } from "@/lib/i18n/messages/pruning-link";
import {
  createPruningLinkAction,
  revokePruningLinkAction,
  type CreatePruningLinkResult,
} from "@/lib/pruning/link-actions";
import type { PruningLinkRow } from "@/lib/pruning/link-data";
import styles from "./pruning-link-card.module.css";

export type { PruningLinkRow };

// The worker pruning link card (İP22,
// docs/superpowers/specs/2026-12-02-budama-usta-baglantisi-design.md §4): the
// parcel's owner (portal) or back office (operasyon) makes an account-free
// link for the pruning worker. Its URL, QR and WhatsApp button are shown once,
// until closed; the list shows the active links without their tokens.

type Disabled = "demo" | "read_only" | null;
type Audience = "owner" | "ops";
type CreateError = Extract<CreatePruningLinkResult, { ok: false }>["error"];

// qrSvg is null when the QR could not be drawn: the URL is still shown.
export type CreatedLink = { url: string; expiresAt: string; qrSvg: string | null };

// Calls the create action and draws the QR of the new link.
export async function createLink(
  create: (parcelId: string) => Promise<CreatePruningLinkResult>,
  parcelId: string,
): Promise<{ created: CreatedLink } | { error: CreateError }> {
  let result: CreatePruningLinkResult;
  try {
    result = await create(parcelId);
  } catch {
    return { error: "failed" };
  }
  if (!result.ok) return { error: result.error };
  // The link exists now: a QR failure must not hide its only showing.
  const qrSvg = await QRCode.toString(result.url, { type: "svg", margin: 1 }).catch(() => null);
  return { created: { url: result.url, expiresAt: result.expiresAt, qrSvg } };
}

const DISABLED_TEXT = { demo: T.demoDisabled, read_only: T.readOnlyDisabled } as const;

const ERROR_TEXT: Record<CreateError | "revoke", string> = {
  demo: T.demoDisabled,
  read_only: T.readOnlyDisabled,
  no_advice: T.noAdvice,
  failed: T.failed,
  revoke: T.revokeFailed,
};

type CardProps = {
  parcelId: string;
  available: boolean;
  links: PruningLinkRow[];
  disabled: Disabled;
  audience: Audience;
};

export function PruningLinkCard({
  create = createPruningLinkAction,
  revoke = revokePruningLinkAction,
  ...props
}: CardProps & {
  create?: (parcelId: string) => Promise<CreatePruningLinkResult>;
  revoke?: (linkId: string, parcelId: string) => Promise<{ ok: boolean }>;
}) {
  const [created, setCreated] = useState<CreatedLink | null>(null);
  const [error, setError] = useState<CreateError | "revoke" | null>(null);
  const [pending, startTransition] = useTransition();

  return (
    <PruningLinkCardView
      {...props}
      created={created}
      error={error}
      pending={pending}
      onCreate={() =>
        startTransition(async () => {
          setError(null);
          const result = await createLink(create, props.parcelId);
          if ("created" in result) setCreated(result.created);
          else setError(result.error);
        })
      }
      onClose={() => setCreated(null)}
      onRevoke={(linkId) =>
        startTransition(async () => {
          setError(null);
          const result = await revoke(linkId, props.parcelId).catch(() => ({ ok: false }));
          if (!result.ok) setError("revoke");
        })
      }
    />
  );
}

export function PruningLinkCardView({
  available,
  links,
  disabled,
  audience,
  created,
  error,
  pending,
  onCreate,
  onClose,
  onRevoke,
}: Omit<CardProps, "parcelId"> & {
  created: CreatedLink | null;
  error: CreateError | "revoke" | null;
  pending: boolean;
  onCreate: () => void;
  onClose: () => void;
  onRevoke: (linkId: string) => void;
}) {
  const [copied, setCopied] = useState(false);
  if (!available && links.length === 0 && !created) return null;

  const reason = disabled ? DISABLED_TEXT[disabled] : available ? null : T.noAdvice;
  // Ops links are orchadOS's; an owner link is "Siz" to the owner who made
  // it, "Bahçe sahibi" to a co-owner and to back office.
  const by = (l: PruningLinkRow) =>
    l.createdRole === "ops"
      ? T.createdBy.ops
      : audience === "owner" && l.mine
        ? T.createdBy.you
        : T.createdBy.owner;

  return (
    <Panel
      title={T.cardTitle}
      description={T.cardLead}
      id="budama-baglantisi"
      testId="pruning-link-card"
      className={styles.card}
    >
      {error && (
        <Alert tone="danger" role="alert">
          <p>{ERROR_TEXT[error]}</p>
        </Alert>
      )}
      {created ? (
        <div className={styles.cardCreated} data-testid="pruning-link-created">
          <label className={styles.cardUrl}>
            <span>{T.urlLabel}</span>
            <input
              readOnly
              value={created.url}
              onFocus={(e) => e.currentTarget.select()}
              data-testid="pruning-link-url"
            />
          </label>
          <div className={styles.cardActions}>
            <Button
              variant="secondary"
              size="sm"
              onClick={() => {
                void navigator.clipboard?.writeText(created.url).then(() => setCopied(true));
              }}
            >
              {copied ? T.copied : T.copy}
            </Button>
            <a
              className={buttonClass({ variant: "secondary", size: "sm" })}
              href={`https://wa.me/?text=${encodeURIComponent(T.shareMessage(created.url))}`}
              target="_blank"
              rel="noopener noreferrer"
            >
              {T.whatsapp}
            </a>
            <Button
              variant="secondary"
              size="sm"
              onClick={() => {
                setCopied(false);
                onClose();
              }}
            >
              {T.close}
            </Button>
          </div>
          {created.qrSvg && (
            <div
              className={styles.cardQr}
              role="img"
              aria-label={T.qrLabel}
              // The SVG comes from the qrcode library, drawn from our own URL.
              dangerouslySetInnerHTML={{ __html: created.qrSvg }}
            />
          )}
          <p className={styles.cardNote}>{T.onceNote}</p>
          <p className="muted">{pruningLinkText.expires(formatDate(created.expiresAt))}</p>
        </div>
      ) : (
        <div className={styles.cardActions}>
          <Button onClick={onCreate} disabled={!!reason || pending}>
            {T.create}
          </Button>
        </div>
      )}
      {reason && (
        <p className="muted" data-testid="pruning-link-disabled">
          {reason}
        </p>
      )}
      {links.length > 0 && (
        <>
          <h3 className={styles.cardListTitle}>{T.active}</h3>
          <ul className={styles.cardList} data-testid="pruning-link-list">
            {links.map((l) => (
              <li key={l.id} data-created-role={l.createdRole}>
                <span>{T.listLine(formatDate(l.createdAt), by(l), formatDate(l.expiresAt))}</span>
                <Button
                  variant="danger"
                  size="sm"
                  disabled={!!disabled || pending}
                  onClick={() => onRevoke(l.id)}
                >
                  {T.revoke}
                </Button>
              </li>
            ))}
          </ul>
        </>
      )}
    </Panel>
  );
}
