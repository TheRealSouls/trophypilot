from pathlib import Path

import cv2
import numpy as np
from scipy.signal import find_peaks

# Settings
VIDEO_FOLDER = Path("videos")          # folder containing the trial videos
X1, X2, Y1, Y2 = 200, 440, 160, 400    # region of interest (red rectangle in Figure 8)
SMOOTHING_SECONDS = 0.5                # length of the moving average (s)
PROMINENCE = 15                        # ignore bumps smaller than this
MIN_SECONDS_BETWEEN = 5                # peaks must be at least this far apart (s)


def analyse_video(video_path):
    """Find the period and frequency of the colour oscillations in one video."""
    cap = cv2.VideoCapture(str(video_path))
    fps = cap.get(cv2.CAP_PROP_FPS)    # frames per second (30)

    intensities = []                   # mean brightness of each frame
    timestamps = []                    # time of each frame (s)
    frame_count = 0

    # Go through the video one frame at a time.
    while True:
        ret, frame = cap.read()        # read the next frame
        if not ret:                    # 'ret' is False once the video ends
            break

        # Convert the colour frame to greyscale, so each pixel is one
        # brightness number from 0 (black) to 255 (white).
        grey = cv2.cvtColor(frame, cv2.COLOR_BGR2GRAY)

        # Keep only the region of interest: the solution inside the beaker
        # (red rectangle in Figure 8).
        roi = grey[Y1:Y2, X1:X2]

        # Average the brightness of the region. As the solution swings
        # between dark and light, this average rises and falls.
        intensities.append(float(np.mean(roi)))

        # Record the time of this frame: frame number divided by frames/second.
        timestamps.append(frame_count / fps)
        frame_count += 1

    cap.release()

    intensities = np.array(intensities)
    timestamps = np.array(timestamps)

    # Smooth the brightness with a 0.5 s moving average to reduce noise.
    window = max(1, int(SMOOTHING_SECONDS * fps))
    smoothed = np.convolve(intensities, np.ones(window) / window, mode="same")

    # Find the peaks: the moments the brightness reaches a local maximum.
    # 'prominence' ignores small bumps. 'distance' stops two peaks being
    # found less than MIN_SECONDS_BETWEEN apart.
    peaks, _ = find_peaks(
        smoothed,
        prominence=PROMINENCE,
        distance=max(1, int(fps * MIN_SECONDS_BETWEEN)),
    )

    # Need at least two peaks to measure a period.
    if len(peaks) < 2:
        print(f"  ! {video_path.name}: fewer than 2 peaks, no period measurable")
        return None

    # The real time at which each peak happened.
    peak_times = timestamps[peaks]

    # Mean period = (last peak - first peak) / (n - 1),
    # the same as the average gap between consecutive peaks.
    n = len(peaks)
    mean_period = (peak_times[-1] - peak_times[0]) / (n - 1)
    frequency = 1.0 / mean_period      # frequency is the reciprocal of the period

    return {
        "name": video_path.name,
        "n_peaks": n,
        "first_peak": peak_times[0],
        "last_peak": peak_times[-1],
        "period": mean_period,
        "frequency": frequency,
    }


# Analyse every video in the folder and print the results.
for video_path in sorted(VIDEO_FOLDER.glob("*.mp4")):
    result = analyse_video(video_path)
    if result is not None:
        print(
            f"{result['name']}: n = {result['n_peaks']}, "
            f"first = {result['first_peak']:.2f} s, last = {result['last_peak']:.2f} s, "
            f"T = {result['period']:.2f} s, f = {result['frequency']:.4f} Hz"
        )