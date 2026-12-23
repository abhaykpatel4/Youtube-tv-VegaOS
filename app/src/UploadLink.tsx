import * as React from 'react';
import {useEffect, useState} from 'react';
import {Dimensions, StyleSheet, Text, View} from 'react-native';

const px = (n: number) => Math.round((n * Dimensions.get('window').width) / 1920);
const LINK_MS = 15000;

interface Props {
  visible: boolean; // YouTube's home screen is showing
  ready: boolean; // it has finished loading, so the link's time can start
  link: string;
  error: string;
}

/** The upload link, shown for a short while at the top right of YouTube's home screen. */
export const UploadLink = ({visible, ready, link, error}: Props) => {
  // The link that has been shown long enough. A new address is shown again.
  const [seen, setSeen] = useState('');
  useEffect(() => {
    if (!ready || !link || link === seen) { return; }
    const t = setTimeout(() => setSeen(link), LINK_MS);
    return () => clearTimeout(t);
  }, [ready, link, seen]);

  if (!visible || (link && link === seen)) { return null; }
  return (
    <View style={styles.pill} pointerEvents="none">
      <Text style={styles.pillText} numberOfLines={1}>
        {link ? 'Add videos: ' : 'Connect to Wi-Fi to add videos'}
        {link ? <Text style={styles.pillLink}>{link}</Text> : null}
        {'   ·   ☰ My Videos'}
        {error ? `   (server: ${error})` : ''}
      </Text>
    </View>
  );
};

const styles = StyleSheet.create({
  pill: {
    position: 'absolute',
    top: px(8),
    right: px(48),
    paddingHorizontal: px(20),
    paddingVertical: px(5),
    borderRadius: px(40),
    borderWidth: px(2),
    borderColor: '#e8317a',
    backgroundColor: 'rgba(14,14,18,0.88)',
  },
  pillText: {color: '#d6d6de', fontSize: px(24)},
  pillLink: {color: '#ff5aa5', fontWeight: '700'},
});
