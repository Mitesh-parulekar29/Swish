import swishLogoLight from "../assets/swish-logo-light.png";
import swishLogoDark from "../assets/swish-logo-dark.png";

/**
 * Reusable SWISH wordmark component.
 * Renders the black variant on light theme and white variant on dark theme,
 * preserving the original aspect ratio without distortion.
 */
export default function SwishLogo({
  height = 24,
  tone = "auto",
  decorative = false,
  className = "",
}) {
  const alt = decorative ? "" : "swish";
  const ariaHidden = decorative ? true : undefined;
  const style = { "--logo-height": `${height}px` };

  if (tone === "dark") {
    return (
      <img
        src={swishLogoDark}
        alt={alt}
        aria-hidden={ariaHidden}
        className={`swish-logo ${className}`.trim()}
        style={style}
      />
    );
  }

  if (tone === "light") {
    return (
      <img
        src={swishLogoLight}
        alt={alt}
        aria-hidden={ariaHidden}
        className={`swish-logo ${className}`.trim()}
        style={style}
      />
    );
  }

  return (
    <span className={`swish-logo-auto ${className}`.trim()} style={style}>
      <img
        src={swishLogoLight}
        alt={alt}
        aria-hidden={ariaHidden}
        className="swish-logo swish-logo-light"
      />
      <img
        src={swishLogoDark}
        alt=""
        aria-hidden="true"
        className="swish-logo swish-logo-dark"
      />
    </span>
  );
}
