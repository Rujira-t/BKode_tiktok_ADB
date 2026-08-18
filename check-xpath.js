const { remote } = require("webdriverio");

(async () => {
  const driver = await remote({
    hostname: "127.0.0.1",
    port: 4723,
    path: "/",
    capabilities: {
      platformName: "Android",
      "appium:automationName": "UiAutomator2",
      "appium:deviceName": "Android",
      "appium:udid": "9888da354433304e54",
      "appium:appPackage": "com.ss.android.ugc.trill",
      "appium:noReset": true
    }
  });

  const xpath = '//androidx.viewpager.widget.ViewPager//android.widget.GridView/android.widget.FrameLayout[1]/android.widget.ImageView';

  const els = await driver.$$(xpath);
  console.log("เจอ:", els.length);

  if (els.length > 0) {
    console.log("คลิกตัวแรก");
    await els[0].click();
  }

  await driver.deleteSession();
})();