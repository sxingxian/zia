import { useLocalSearchParams } from 'expo-router';
import { NewSpace } from '../../../src/family/NewSpace';

export default function New() {
  return <NewSpace join={useLocalSearchParams<{ join?: string }>().join === '1'} />;
}
