import { useEffect, useState } from 'react';
import { Keyboard, Platform } from 'react-native';

/**
 * How tall the on-screen keyboard is (Android only; 0 elsewhere or when it is closed).
 *
 * The app draws edge to edge, and then Android no longer shrinks the window for the keyboard
 * ("adjustResize" is ignored), so fields low on a page hide behind it. Screens pad their bottom
 * by this much instead, which shrinks the page the same way and lets the focused field scroll
 * into view. iOS uses KeyboardAvoidingView.
 */
export function useKeyboardHeight(): number {
  const [height, setHeight] = useState(0);
  useEffect(() => {
    if (Platform.OS !== 'android') return;
    const show = Keyboard.addListener('keyboardDidShow', (e) => setHeight(e.endCoordinates.height));
    const hide = Keyboard.addListener('keyboardDidHide', () => setHeight(0));
    return () => {
      show.remove();
      hide.remove();
    };
  }, []);
  return height;
}
