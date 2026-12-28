const { withMainActivity } = require('expo/config-plugins');

const IMPORT_KEY_EVENT = 'import android.view.KeyEvent';
const IMPORT_CONTROLLER = 'import net.boundcorp.yodel.radio.service.YodelController';

const DISPATCH_SNIPPET = `
  /**
   * Pocket Hardware PTT: when enabled in Radio Hub, holding Volume Down triggers live PTT
   * without touching the screen or popping the system volume slider.
   */
  override fun dispatchKeyEvent(event: KeyEvent): Boolean {
    if (event.keyCode == KeyEvent.KEYCODE_VOLUME_DOWN) {
      val ctrl = YodelController.get(applicationContext)
      if (ctrl.isVolumePttEnabled()) {
        when (event.action) {
          KeyEvent.ACTION_DOWN -> if (event.repeatCount == 0) ctrl.onPttPressed()
          KeyEvent.ACTION_UP -> ctrl.onPttReleased(commit = true)
        }
        return true
      }
    }
    return super.dispatchKeyEvent(event)
  }`;

/**
 * Expo CNG config plugin that injects hardware Volume-Down PTT handling into MainActivity.kt
 * so `expo prebuild --clean` preserves pocket PTT support.
 */
module.exports = function withVolumePtt(config) {
  return withMainActivity(config, (mod) => {
    let src = mod.modResults.contents;

    if (!src.includes(IMPORT_KEY_EVENT)) {
      src = src.replace('import android.os.Bundle', `import android.os.Bundle\n${IMPORT_KEY_EVENT}`);
    }
    if (!src.includes(IMPORT_CONTROLLER)) {
      src = src.replace(
        'import expo.modules.ReactActivityDelegateWrapper',
        `import expo.modules.ReactActivityDelegateWrapper\n${IMPORT_CONTROLLER}`,
      );
    }
    if (!src.includes('override fun dispatchKeyEvent(')) {
      src = src.replace(
        'super.onCreate(null)\n  }',
        `super.onCreate(null)\n  }\n${DISPATCH_SNIPPET}`,
      );
    }

    mod.modResults.contents = src;
    return mod;
  });
};
