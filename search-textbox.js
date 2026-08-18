const { remote } = require("webdriverio");

const udid = process.argv[process.argv.indexOf("-s") + 1];

(async () => {
  const driver = await remote({
    hostname: "127.0.0.1",
    port: 4723,
    path: "/",
    capabilities: {
      platformName: "Android",
      "appium:automationName": "UiAutomator2",
      "appium:deviceName": udid,
      "appium:udid": udid,
      "appium:noReset": true
    }
  });

  try {
    console.log("🔍 ค้นหา TextBox...");

    const boxes = await driver.$$(
      'android=new UiSelector().className("android.widget.EditText")'
    );

    console.log(`เจอ EditText ${boxes.length} ตัว`);

    if (boxes.length > 0) {
      const box = boxes[0];

      await box.click();
      await driver.pause(1000);

      await box.clearValue();
      await box.setValue("หมีขั่วโลก");

      console.log("✅ พิมพ์ข้อความสำเร็จ");
    } else {
      console.log("❌ ไม่เจอ EditText");
    }
  } catch (e) {
    console.error(e);
  }

  await driver.deleteSession();
})();