import { useCallback, useEffect, useState } from "react";
import { AnimatePresence, motion, useMotionValue, useReducedMotion, useSpring, useTransform } from "framer-motion";
import { ArrowLeft, ArrowRight, Wind } from "lucide-react";
import { useLocation, useNavigate } from "react-router-dom";
import { markIntroCompleted } from "../utils/intro";
import "../styles/intro.css";

const SLIDES = [
  {
    eyebrow: "Breathe Better. Live Better.",
    title: "Your Air. Your Health. Your Decisions.",
    description:
      "Understand local air quality and make informed choices about your day.",
    image:
      "https://images.unsplash.com/photo-1552674605-db6ffd4facb5?auto=format&fit=crop&w=2200&q=88",
    imageAlt: "Runners moving along a green park path",
    visualLabel: "A clearer view of your day",
    visualItems: ["Local air quality", "Health-aware guidance", "Activity planning"],
  },
  {
    eyebrow: "Understand The Air Around You",
    title: "Know What You're Breathing.",
    description:
      "Explore current estimates, forecasts, and pollutant trends for your area.",
    image:
      "https://images.unsplash.com/photo-1519501025264-65ba15a82390?auto=format&fit=crop&w=2200&q=88",
    imageAlt: "City skyline in the evening",
    visualLabel: "From readings to understanding",
    visualItems: ["Current conditions", "24-hour outlook", "Pollutant trends"],
  },
  {
    eyebrow: "Your Personal Air-Health Assistant",
    title: "Make Every Breath Count.",
    description:
      "Get activity guidance shaped by your preferences and optional health profile.",
    image:
      "https://images.pexels.com/photos/7665859/pexels-photo-7665859.jpeg?auto=compress&cs=tinysrgb&w=2200",
    imageAlt: "Woman with eyes closed, peacefully taking in a forest setting",
    visualLabel: "Guidance that fits your routine",
    visualItems: ["Your health profile", "Your preferred activities", "Helpful air alerts"],
  },
];

function Intro() {
  const [activeIndex, setActiveIndex] = useState(0);
  const [direction, setDirection] = useState(1);
  const navigate = useNavigate();
  const location = useLocation();
  const prefersReducedMotion = useReducedMotion();
  const pointerX = useMotionValue(0);
  const pointerY = useMotionValue(0);
  const smoothX = useSpring(pointerX, { stiffness: 70, damping: 22 });
  const smoothY = useSpring(pointerY, { stiffness: 70, damping: 22 });
  const rotateY = useTransform(smoothX, [-0.5, 0.5], [-4, 4]);
  const rotateX = useTransform(smoothY, [-0.5, 0.5], [3, -3]);
  const cardX = useTransform(smoothX, [-0.5, 0.5], [8, -8]);
  const cardY = useTransform(smoothY, [-0.5, 0.5], [-7, 7]);
  const slide = SLIDES[activeIndex];

  const finishIntro = useCallback(() => {
    markIntroCompleted();
    const requestedPath = location.state?.from?.pathname;
    const destination =
      requestedPath === "/signup" ? "/signup" : "/login";
    const returnState =
      requestedPath && requestedPath !== "/login" && requestedPath !== "/signup"
        ? { from: location.state.from }
        : undefined;
    navigate(destination, { replace: true, state: returnState });
  }, [location.state, navigate]);

  const changeSlide = useCallback((nextIndex) => {
    if (nextIndex < 0 || nextIndex >= SLIDES.length || nextIndex === activeIndex) {
      return;
    }
    setDirection(nextIndex > activeIndex ? 1 : -1);
    setActiveIndex(nextIndex);
  }, [activeIndex]);

  useEffect(() => {
    const handleKeyDown = (event) => {
      if (event.altKey || event.ctrlKey || event.metaKey) return;
      if (event.key === "ArrowRight") {
        event.preventDefault();
        changeSlide(Math.min(activeIndex + 1, SLIDES.length - 1));
      } else if (event.key === "ArrowLeft") {
        event.preventDefault();
        changeSlide(Math.max(activeIndex - 1, 0));
      } else if (event.key === "Escape") {
        finishIntro();
      }
    };

    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [activeIndex, changeSlide, finishIntro]);

  const handlePointerMove = (event) => {
    if (prefersReducedMotion || event.pointerType !== "mouse") return;
    const bounds = event.currentTarget.getBoundingClientRect();
    pointerX.set((event.clientX - bounds.left) / bounds.width - 0.5);
    pointerY.set((event.clientY - bounds.top) / bounds.height - 0.5);
  };

  const resetPointer = () => {
    pointerX.set(0);
    pointerY.set(0);
  };

  return (
    <main
      className="intro-experience"
      onPointerMove={handlePointerMove}
      onPointerLeave={resetPointer}
    >
      <div className="intro-grain" aria-hidden="true" />
      <header className="intro-header">
        <div className="intro-brand">
          <span className="intro-brand-mark"><Wind size={19} /></span>
          <span>AIGuard <small>Air made clearer</small></span>
        </div>
      </header>

      <div className="intro-stage">
        <AnimatePresence mode="wait" initial={false} custom={direction}>
          <motion.section
            key={activeIndex}
            className={`intro-slide ${activeIndex === 2 ? "intro-slide-breathing" : ""}`}
            custom={direction}
            initial={
              prefersReducedMotion
                ? { opacity: 0 }
                : {
                    opacity: 0,
                    x: direction > 0 ? 36 : -36,
                    rotateY: direction > 0 ? 7 : -7,
                    scale: 0.985,
                  }
            }
            animate={{ opacity: 1, x: 0, rotateY: 0, scale: 1 }}
            exit={
              prefersReducedMotion
                ? { opacity: 0 }
                : {
                    opacity: 0,
                    x: direction > 0 ? -28 : 28,
                    rotateY: direction > 0 ? -5 : 5,
                    scale: 0.985,
                  }
            }
            transition={{ duration: prefersReducedMotion ? 0.18 : 0.68, ease: [0.22, 1, 0.36, 1] }}
            aria-labelledby={`intro-title-${activeIndex}`}
          >
            <motion.div
              className="intro-photo"
              style={{
                backgroundImage: `url("${slide.image}")`,
                rotateX: prefersReducedMotion ? 0 : rotateX,
                rotateY: prefersReducedMotion ? 0 : rotateY,
              }}
              initial={prefersReducedMotion ? false : { scale: 1.08 }}
              animate={{ scale: 1 }}
              transition={{ duration: 1.2, ease: "easeOut" }}
              role="img"
              aria-label={slide.imageAlt}
            />
            <div className="intro-photo-shade" aria-hidden="true" />
            <div className="intro-ambient intro-ambient-one" aria-hidden="true" />
            <div className="intro-ambient intro-ambient-two" aria-hidden="true" />
            {activeIndex === 2 && (
              <div className="intro-airflow" aria-hidden="true">
                <span className="intro-air-current intro-air-current-one" />
                <span className="intro-air-current intro-air-current-two" />
                <i className="intro-air-particle intro-air-particle-one" />
                <i className="intro-air-particle intro-air-particle-two" />
                <i className="intro-air-particle intro-air-particle-three" />
                <i className="intro-air-particle intro-air-particle-four" />
              </div>
            )}

            <div className="intro-copy">
              <motion.p
                className="intro-eyebrow"
                initial={prefersReducedMotion ? false : { opacity: 0, y: 12 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ delay: 0.12, duration: 0.5 }}
              >
                <span />{slide.eyebrow}
              </motion.p>
              <motion.h1
                id={`intro-title-${activeIndex}`}
                initial={prefersReducedMotion ? false : { opacity: 0, y: 20 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ delay: 0.2, duration: 0.58 }}
              >
                {slide.title}
              </motion.h1>
              <motion.p
                className="intro-description"
                initial={prefersReducedMotion ? false : { opacity: 0, y: 18 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ delay: 0.3, duration: 0.58 }}
              >
                {slide.description}
              </motion.p>
              <div className="intro-trust-line">
                <span><i /> Environmental guidance, made personal</span>
                <span>Built around your day</span>
              </div>
            </div>

            <motion.aside
              className="intro-glass-card"
              style={{
                x: prefersReducedMotion ? 0 : cardX,
                y: prefersReducedMotion ? 0 : cardY,
              }}
              initial={prefersReducedMotion ? false : { opacity: 0, y: 18 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ delay: 0.38, duration: 0.65 }}
              aria-label={slide.visualLabel}
            >
              <span className="intro-card-kicker"><Wind size={14} /> AIGUARD AI</span>
              <strong>{slide.visualLabel}</strong>
              <ul>
                {slide.visualItems.map((item) => (
                  <li key={item}><span />{item}</li>
                ))}
              </ul>
            </motion.aside>
          </motion.section>
        </AnimatePresence>
      </div>

      <nav className="intro-navigation" aria-label="Introduction slides">
        <button className="intro-skip" type="button" onClick={finishIntro}>
          Skip introduction <ArrowRight size={15} />
        </button>

        <div className="intro-progress" aria-label={`Slide ${activeIndex + 1} of ${SLIDES.length}`}>
          {SLIDES.map((item, index) => (
            <button
              key={item.title}
              type="button"
              className={`intro-progress-step ${index === activeIndex ? "active" : ""}`}
              onClick={() => changeSlide(index)}
              aria-label={`Go to slide ${index + 1}: ${item.title}`}
              aria-current={index === activeIndex ? "step" : undefined}
            >
              <span />
            </button>
          ))}
        </div>

        <div className="intro-navigation-actions">
          {activeIndex > 0 && (
            <button
              className="intro-back"
              type="button"
              onClick={() => changeSlide(activeIndex - 1)}
            >
              <ArrowLeft size={16} /> Back
            </button>
          )}
          {activeIndex < SLIDES.length - 1 ? (
            <button
              className="intro-next"
              type="button"
              onClick={() => changeSlide(activeIndex + 1)}
            >
              Next <ArrowRight size={16} />
            </button>
          ) : (
            <button className="intro-next" type="button" onClick={finishIntro}>
              Get Started <ArrowRight size={16} />
            </button>
          )}
        </div>
      </nav>
    </main>
  );
}

export default Intro;
