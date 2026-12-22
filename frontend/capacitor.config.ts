import type { CapacitorConfig } from '@capacitor/cli';

const config: CapacitorConfig = {
  appId: 'com.tomsgym.app',
  appName: "Tom’s Gym",
  webDir: 'dist',
  server: {
    androidScheme: 'https',
  },
  android: {
    adjustMarginsForEdgeToEdge: 'auto',
  },
  plugins: {
    StatusBar: {
      style: 'DARK',
      backgroundColor: '#1C1A17',
    },
  },
};

export default config;
