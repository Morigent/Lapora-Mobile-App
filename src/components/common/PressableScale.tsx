import {
  Pressable,
  type PressableProps,
  type StyleProp,
  type ViewStyle,
} from 'react-native';
import Animated, {
  useAnimatedStyle,
  useSharedValue,
  withTiming,
} from 'react-native-reanimated';

import { motion } from '@/constants/design';

type Props = Omit<PressableProps, 'children'> & {
  children: React.ReactNode;
  style?: StyleProp<ViewStyle>;
  /** Scale on press. Disabled for large surfaces that should not move. */
  scaleTo?: number;
  haptic?: boolean;
};

const AnimatedPressable = Animated.createAnimatedComponent(Pressable);

export function PressableScale({
  style,
  scaleTo = motion.pressScale,
  onPressIn,
  onPressOut,
  children,
  ...rest
}: Props) {
  const scale = useSharedValue(1);
  const animatedStyle = useAnimatedStyle(() => ({
    transform: [{ scale: scale.value }],
  }));

  return (
    <AnimatedPressable
      {...rest}
      style={[style, animatedStyle]}
      onPressIn={(event) => {
        scale.set(withTiming(scaleTo, { duration: Math.round(motion.pressMs * 0.6) }));
        onPressIn?.(event);
      }}
      onPressOut={(event) => {
        scale.set(withTiming(1, { duration: motion.pressMs }));
        onPressOut?.(event);
      }}
    >
      {children}
    </AnimatedPressable>
  );
}
