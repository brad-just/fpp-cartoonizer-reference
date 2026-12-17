// apps/mobile/index.js
import 'react-native-gesture-handler';     // must be first
import * as WebBrowser from 'expo-web-browser';
WebBrowser.maybeCompleteAuthSession(); 

import 'expo-router/entry';