import { useEffect, useRef, useState } from 'react';
import { ActivityIndicator, Platform, RefreshControl, ScrollView, Text, View } from 'react-native';
import Card from './Card';
import Btn from './Btn';
import { useShort, useWide } from '../utils/wide';
import { C, common } from '../theme';

const WEB = Platform.OS === 'web';
const PULL_AT = 60;   // how far (px) the page must be pulled before it refreshes
const SPINNER_H = 44; // height of the spinner row while refreshing

// react-native-web ignores RefreshControl, so on the web build we draw the pull-to-refresh ourselves.
// It only works while the list is scrolled to the top; phones use the normal RefreshControl.
function touchY(e) {
  const t = e.nativeEvent.touches?.[0] || e.nativeEvent.changedTouches?.[0];
  return t ? t.pageY : e.nativeEvent.pageY;
}

// A scrolling screen that handles loading, errors and pull-to-refresh.
// Pass the object returned by useLoad() as `load`.
// narrow: on a wide window, keep the content in a centered column (good for forms)
// scrollKey: when this value changes (for example the page number of a list), the screen scrolls back to the top
export default function Page({ title, load, children, narrow, scrollKey }) {
  const wide = useWide();
  const short = useShort(); // a phone on its side: tighter spacing
  const first = load.loading && load.data === null;
  const scroller = useRef(null);
  const [pull, setPull] = useState(0);        // how far the student has dragged down (web only)
  const [spinning, setSpinning] = useState(false);
  const pullRef = useRef(0);                  // latest drag distance, updated on every touch move
  const frame = useRef(null);                 // the pending screen update (at most one per frame)
  const startY = useRef(null);
  const atTop = useRef(true);
  const refreshing = spinning || (load.loading && !first);

  useEffect(() => { scroller.current?.scrollTo?.({ y: 0, animated: false }); }, [scrollKey]);
  useEffect(() => () => { if (frame.current) cancelAnimationFrame(frame.current); }, []);

  // Touch moves can come many times a frame. Store each value, and redraw once per frame.
  const showPull = (v) => {
    pullRef.current = v;
    if (frame.current == null) {
      frame.current = requestAnimationFrame(() => {
        frame.current = null;
        setPull(pullRef.current);
      });
    }
  };

  const webPull = {
    onScroll: (e) => { atTop.current = (e.nativeEvent?.contentOffset?.y ?? 0) <= 0; },
    onTouchStart: (e) => { startY.current = atTop.current && !refreshing ? touchY(e) : null; },
    onTouchMove: (e) => {
      if (startY.current == null) return;
      const d = touchY(e) - startY.current;
      if (d > 0) showPull(Math.min(d * 0.6, SPINNER_H + 30));
      else if (pullRef.current) showPull(0);
    },
    onTouchEnd: () => {
      const doRefresh = pullRef.current >= PULL_AT && !refreshing; // a second pull while loading does nothing
      startY.current = null;
      pullRef.current = 0;
      setPull(0);
      if (doRefresh) {
        setSpinning(true);
        Promise.resolve(load.reload()).finally(() => setSpinning(false));
      }
    },
  };

  const showSpinner = WEB && (spinning || pull > 0);

  return (
    <ScrollView
      ref={scroller}
      contentContainerStyle={[common.pad, wide && { padding: 28, paddingBottom: 40 }, short && { padding: 14, paddingBottom: 20 }]}
      refreshControl={WEB ? undefined : <RefreshControl refreshing={refreshing} onRefresh={load.reload} />}
      style={WEB ? { overscrollBehaviorY: 'contain' } : null}
      scrollEventThrottle={WEB ? 16 : undefined}
      {...(WEB ? webPull : {})}
    >
      {showSpinner ? (
        <View style={{ height: spinning ? SPINNER_H : pull, alignItems: 'center', justifyContent: 'center', overflow: 'hidden' }}>
          <ActivityIndicator color={C.g7} />
        </View>
      ) : null}
      <View style={wide && narrow ? { width: '100%', maxWidth: 560, alignSelf: 'center' } : null}>
        {title ? <Text style={[common.h2, wide && { fontSize: 24 }, short && { fontSize: 18 }]}>{title}</Text> : null}
        {first ? (
          <ActivityIndicator style={{ marginTop: 40 }} color={C.g7} />
        ) : load.error ? (
          <Card>
            <Text style={{ color: C.bad }}>{load.error}</Text>
            <Btn title="Try again" kind="ghost" onPress={load.reload} />
          </Card>
        ) : (
          children
        )}
      </View>
    </ScrollView>
  );
}
