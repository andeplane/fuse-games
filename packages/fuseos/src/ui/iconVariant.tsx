import type { ComponentType, SVGProps } from "react";
type IconVariant = "32x32_4" | "16x16_4";
type IconProps = Omit<SVGProps<SVGSVGElement>, "ref">;
export type IconComponent = ComponentType<
  IconProps & { variant?: IconVariant }
>;

/** Adapts icons that ship in a single size so they can be requested at any size. */
export function fixed<V extends IconVariant>(
  Icon: ComponentType<IconProps & { variant?: V }>,
  variant: V,
): IconComponent {
  return function FixedIcon({
    variant: _requested,
    ...rest
  }: IconProps & { variant?: IconVariant }) {
    return <Icon variant={variant} {...rest} />;
  };
}
