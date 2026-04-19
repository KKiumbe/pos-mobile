import NetInfo from "@react-native-community/netinfo";

export function subscribeToConnectivity(callback: (isOnline: boolean) => void) {
  return NetInfo.addEventListener((state) => {
    callback(Boolean(state.isConnected && state.isInternetReachable !== false));
  });
}
