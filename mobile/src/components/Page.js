import { useEffect, useRef, useState } from 'react';
import { ActivityIndicator, Animated, Platform, RefreshControl, ScrollView, StyleSheet, Text, View, useWindowDimensions } from 'react-native';
import Card from './Card';
import Btn from './Btn';
import { useShort, useWide } from '../utils/wide';
import { C, common } from '../theme';

const WEB = Platform.OS === 'web';
const PULL_AT = 70;  // how far (px) the page must be pulled down before it refreshes
const TRAVEL = 110;  // the most the page can be pulled down (px)
const DRAG = 0.6;    // the page moves a little less than the finger, like Facebook's pull
const CIRCLE = 38;   // the spinner circle's size (px)

// react-native-web ignores RefreshControl, so on the web build we draw the pull-to-refresh ourselves.
// The page moves through an animated value, not through React state, so it follows the finger smoothly.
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
  const { height: winH } = useWindowDimensions();
  const tight = wide && !short && winH < 800; // a laptop window (e.g. a 1080p screen at 125-150% scaling): a little less padding so a screen can fit without scrolling
  const first = load.loading && load.data === null;
  const scroller = useRef(null);
  const pullY = useRef(new Animated.Value(0)).current; // how far the page is pulled down (web only)
  const [spinning, setSpinning] = useState(false);
  const pullRef = useRef(0);                           // the latest pull distance, for the release check
  const startY = useRef(null);
  const atTop = useRef(true);
  const refreshing = spinning || (load.loading && !first);

  useEffect(() => { scroller.current?.scrollTo?.({ y: 0, animated: false }); }, [scrollKey]);

  const settle = (to) => Animated.spring(pullY, { toValue: to, useNativeDriver: false, speed: 20, bounciness: 0 }).start();

  const webPull = {
    onScroll: (e) => { atTop.current = (e.nativeEvent?.contentOffset?.y ?? 0) <= 0; },
    onTouchStart: (e) => { startY.current = atTop.current && !refreshing ? touchY(e) : null; },
    onTouchMove: (e) => {
      if (startY.current == null) return;
      const d = touchY(e) - startY.current;
      const v = d > 0 ? Math.min(d * DRAG, TRAVEL) : 0;
      pullRef.current = v;
      pullY.setValue(v); // no re-render: the animation only moves the page
    },
    onTouchEnd: () => {
      const doRefresh = pullRef.current >= PULL_AT && !refreshing; // a second pull while loading does nothing
      startY.current = null;
      pullRef.current = 0;
      if (doRefresh) {
        setSpinning(true);
        settle(PULL_AT); // hold the page where the spinner shows
        Promise.resolve(load.reload()).finally(() => { setSpinning(false); settle(0); });
      } else {
        settle(0);
      }
    },
  };

  // The spinner circle sits in the gap the page leaves behind: centred between the top of the screen and the page.
  const circleY = pullY.interpolate({ inputRange: [0, 200], outputRange: [-CIRCLE / 2, 100 - CIRCLE / 2] });
  const circleOpacity = pullY.interpolate({ inputRange: [0, PULL_AT], outputRange: [0, 1], extrapolate: 'clamp' });

  return (
    <View style={styles.screen}>
      {WEB ? (
        <Animated.View pointerEvents="none" style={[styles.pullWrap, { transform: [{ translateY: circleY }], opacity: circleOpacity }]}>
          <View style={styles.pullDot}>
            <ActivityIndicator color={C.g7} />
          </View>
        </Animated.View>
      ) : null}
      <Animated.View style={[styles.page, { transform: [{ translateY: pullY }] }]}>
        <ScrollView
          ref={scroller}
          contentContainerStyle={[common.pad, wide && { padding: 28, paddingBottom: 40 }, tight && { padding: 20, paddingBottom: 20 }, short && { padding: 14, paddingBottom: 20 }]}
          refreshControl={WEB ? undefined : <RefreshControl refreshing={refreshing} onRefresh={load.reload} />}
          style={WEB ? { overscrollBehaviorY: 'contain' } : null}
          scrollEventThrottle={WEB ? 16 : undefined}
          {...(WEB ? webPull : {})}
        >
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
      </Animated.View>
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, overflow: 'hidden', backgroundColor: C.bg },
  page: { flex: 1 },
  pullWrap: { position: 'absolute', top: 0, left: 0, right: 0, alignItems: 'center', zIndex: 5 },
  pullDot: { width: CIRCLE, height: CIRCLE, borderRadius: CIRCLE / 2, backgroundColor: '#FFFFFF', borderWidth: 1, borderColor: '#DDE5E0', alignItems: 'center', justifyContent: 'center' },
});
