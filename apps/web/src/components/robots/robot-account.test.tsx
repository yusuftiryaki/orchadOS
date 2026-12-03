import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { opsRobotsText } from "@/lib/i18n/messages/ops-robots";
import { RobotEnvBlock } from "./robot-env-block";
import { RobotRegisterForm } from "./robot-register-form";

// The server actions module is "use server"; the form only passes it on.
vi.mock("@/app/operasyon/robotlar/actions", () => ({
  registerRobotAction: async () => ({ error: null }),
  resetRobotPasswordAction: async () => ({ error: null }),
}));

describe("RobotEnvBlock", () => {
  it("shows the robot.env once, with the warning that it is not shown again", () => {
    const html = renderToStaticMarkup(
      <RobotEnvBlock
        notice="MARABA-01 kaydedildi."
        account={{
          robotId: "92000000-0000-4000-8000-000000000001",
          email: "robot-ab@robots.orchados.invalid",
          password: "Secret32",
          supabaseUrl: "https://example.supabase.co",
          anonKey: "anon.key",
        }}
      />,
    );
    expect(html).toContain("ORCHADOS_ROBOT_PASSWORD=Secret32");
    expect(html).toContain("ORCHADOS_ROBOT_ID=92000000-0000-4000-8000-000000000001");
    expect(html).toContain("bir daha gösterilmez");
    // Only the ORCHADOS_* lines change (the joystick MAC stays), then a restart.
    expect(html).toContain("MARABA_JOYSTICK_MAC");
    expect(html).toContain("sudo systemctl restart robot");
    expect(html).toContain(opsRobotsText.env.copy);
  });
});

describe("RobotRegisterForm", () => {
  it("asks for no e-mail: the account is generated", () => {
    const html = renderToStaticMarkup(
      <RobotRegisterForm
        models={[{ id: "91600000-0000-4000-8000-000000000001", name: "MARABA-I" }]}
      />,
    );
    expect(html).not.toContain('name="email"');
    for (const field of ["name", "robot_model_id", "manufacturer", "serial_number"]) {
      expect(html).toContain(`name="${field}"`);
    }
  });
});
