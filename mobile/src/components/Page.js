import { useEffect, useRef } from 'react';
import { ActivityIndicator, RefreshControl, ScrollView, Text, View } from 'react-native';
import Card from './Card';
import Btn from './Btn';
import { useShort, useWide } from '../utils/wide';
import { C, common } from '../theme';

// A scrolling screen that handles loading, errors and pull-to-refresh.
// Pass the object returned by useLoad() as `load`.
// narrow: on a wide window, keep the content in a centered column (good for forms)
// scrollKey: when this value changes (for example the page number of a list), the screen scrolls back to the top
export default function Page({ title, load, children, narrow, scrollKey }) {
  const wide = useWide();
  const short = useShort(); // a phone on its side: tighter spacing
  const first = load.loading && load.data === null;
  const scroller = useRef(null);
  useEffect(() => { scroller.current?.scrollTo?.({ y: 0, animated: false }); }, [scrollKey]);
  return (
    <ScrollView
      ref={scroller}
      contentContainerStyle={[common.pad, wide && { padding: 28, paddingBottom: 40 }, short && { padding: 14, paddingBottom: 20 }]}
      refreshControl={<RefreshControl refreshing={load.loading && !first} onRefresh={load.reload} />}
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
  );
}
