import { View } from 'react-native';
import { usePopupZoom } from '../utils/wide';

// Wrap the contents of every <Modal> in this. A pop-up is drawn outside the zoomed app frame,
// so on a large portrait screen (an iPad Pro) it is zoomed here to match the app behind it.
// Phones, the iPad Mini and desktop windows are not zoomed, and get the normal flex layout.
export default function PopupZoom({ children }) {
  const z = usePopupZoom();
  const style = z === 1
    ? { flex: 1 }
    : { width: `calc(100vw / ${z})`, height: `calc(100vh / ${z})`, zoom: z, flexShrink: 0 };
  return <View style={style}>{children}</View>;
}
