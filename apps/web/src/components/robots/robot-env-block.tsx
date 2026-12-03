"use client";

import { useState } from "react";
import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { opsRobotsText } from "@/lib/i18n/messages/ops-robots";
import { robotEnvFile, type RobotAccount } from "@/lib/robots/account";
import styles from "./robot-account.module.css";

const T = opsRobotsText.env;

// The robot's ~/robot.env after registering or a new password. The values
// live only in the state of the component that called the action: leaving
// or reloading the page drops them, and nothing shows them again.
export function RobotEnvBlock({ account, notice }: { account: RobotAccount; notice: string }) {
  // null: not tried yet; false: the browser refused (select the text instead).
  const [copied, setCopied] = useState<boolean | null>(null);
  const text = robotEnvFile(account);
  return (
    <div className={styles.env} data-testid="robot-env">
      <Alert tone="success" role="status">
        <p>{notice}</p>
      </Alert>
      <Alert tone="warning" title={T.title}>
        <p>{T.once}</p>
        <p>{T.apply}</p>
      </Alert>
      <pre className={styles.envText} aria-label={T.label} data-testid="robot-env-text">
        {text}
      </pre>
      <Button
        variant="secondary"
        size="sm"
        onClick={() => {
          if (!navigator.clipboard) {
            setCopied(false);
            return;
          }
          navigator.clipboard.writeText(text).then(
            () => setCopied(true),
            () => setCopied(false),
          );
        }}
      >
        {copied ? T.copied : T.copy}
      </Button>
      {copied === false && (
        <p role="alert" data-testid="robot-env-copy-failed">
          {T.copyFailed}
        </p>
      )}
    </div>
  );
}
