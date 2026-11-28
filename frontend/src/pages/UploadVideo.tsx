import React, { useState, useEffect, useRef } from "react";
import { useParams, useNavigate, Link } from "react-router-dom";
import { motion } from "framer-motion";
import { ArrowLeft, Upload, Dumbbell } from "lucide-react";
import axios from "axios";
import Layout from "../components/Layout";
import { API_URL } from "../config";
import { useToast } from "../components/ui/use-toast";
import { reportUploadError } from "../lib/telemetry";
import { uploadVideo } from "../lib/resumableUpload";
import { useUploadGuard } from "../lib/useUploadGuard";
import { triggerLiftingAnalysis } from "../lib/api";
import { getEmail, getUserId, remember } from "../lib/identity";
import { AUTO_HELPER, AUTO_LIFT_TYPE, autoLiftTypeEnabled, offersAutomatic } from "../lib/autoLiftType";
import { getDeleteAfterAnalysis, setDeleteAfterAnalysis } from "../lib/videoRetention";
import { DeleteAfterAnalysisCheckbox } from "../components/VideoRetention";

interface UserProfile {
  best_lifts: {
    type: string;
    best_weight: number;
    competition_name: string;
    competition_id: number;
  }[];
}

// Rep lifts (pushups, situps) collect no weight. Module-level so
// it can never be shadowed by a block-scoped binding inside the render tree.
function isBodyweightLift(liftType: string): boolean {
  return liftType === 'Pushup' || liftType === 'Situp' || liftType === AUTO_LIFT_TYPE;
}

const UploadVideo: React.FC = () => {
  const { id } = useParams<{ id: string }>();
  const navigate = useNavigate();
  const { toast } = useToast();
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [liftType, setLiftType] = useState<string>("Squat");
  const [weight, setWeight] = useState<string>("");
  const [isUploading, setIsUploading] = useState(false);
  const [uploadProgress, setUploadProgress] = useState(0);
  const [error, setError] = useState<string | null>(null);

  // Keep the device awake + warn before navigating away during an upload.
  useUploadGuard(isUploading);
  const [userProfile, setUserProfile] = useState<UserProfile | null>(null);
  const [email, setEmail] = useState<string>(() => getEmail() ?? "");
  const [autoOffered, setAutoOffered] = useState(false);
  const [deleteAfter, setDeleteAfter] = useState<boolean>(getDeleteAfterAnalysis);
  const pickedRef = useRef(false);

  useEffect(() => {
    if (!id) return;
    let cancelled = false;
    axios
      .get(`${API_URL}/competitions/${id}`)
      .then((res) => {
        const comp = res.data?.competition ?? {};
        if (cancelled || !offersAutomatic(autoLiftTypeEnabled(res.data), comp.lifttypes, comp.mode)) return;
        setAutoOffered(true);
        if (!pickedRef.current) setLiftType(AUTO_LIFT_TYPE);
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [id]);

  // Default weights for each lift type
  const defaultWeights = {
    "Squat": "60",
    "Bench": "40",
    "Deadlift": "80"
  };

  const getWeightForLiftType = (type: string) => {
    if (userProfile?.best_lifts) {
      const bestLift = userProfile.best_lifts.find(lift => lift.type === type);
      if (bestLift) {
        return bestLift.best_weight.toString();
      }
    }
    return defaultWeights[type as keyof typeof defaultWeights] || "0";
  };

  useEffect(() => {
    const fetchUserProfile = async () => {
      try {
        const userId = getUserId();
        if (!userId) {
          // Set default weight if no user profile
          setWeight(getWeightForLiftType(liftType));
          return;
        }

        const response = await axios.get(`${API_URL}/users/${userId}`);
        setUserProfile(response.data);

        // Set initial weight based on best lift or default
        const bestLift = response.data.best_lifts?.find(
          (lift: any) => lift.type === liftType
        );
        setWeight(bestLift ? bestLift.best_weight.toString() : getWeightForLiftType(liftType));
      } catch (err) {
        console.error("Error fetching user profile:", err);
        // Set default weight if error fetching profile
        setWeight(getWeightForLiftType(liftType));
      }
    };

    fetchUserProfile();
  }, []);

  // Update weight when lift type changes
  useEffect(() => {
    setWeight(getWeightForLiftType(liftType));
  }, [liftType, userProfile]);

  const handleLiftTypeChange = (e: React.ChangeEvent<HTMLSelectElement>) => {
    const newLiftType = e.target.value;
    pickedRef.current = true;
    setLiftType(newLiftType);
    setWeight(getWeightForLiftType(newLiftType));
  };

  const handleFileSelect = (event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    if (file) {
      setSelectedFile(file);
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedFile || !liftType || (!weight && !isBodyweightLift(liftType))) {
      setError("Please fill in all fields");
      return;
    }

    setIsUploading(true);
    setUploadProgress(0);
    setError(null);

    try {
      // Ensure weight is a valid number and convert to string. Bodyweight
      // lifts (pushups) collect no weight, so they post 0.
      const weightValue = isBodyweightLift(liftType) ? 0 : parseFloat(weight);
      if (isNaN(weightValue)) {
        setError("Please enter a valid weight");
        setIsUploading(false);
        return;
      }

      // Check for user_id or email
      const userId = getUserId();
      if (!userId && !email) {
        setError("Please enter your email address to upload.");
        return;
      }

      // For direct uploads, use a default competition_id
      // For challenge uploads, use the provided id
      const competitionId = id || '1'; // Using '1' as default for direct uploads

      // Direct-to-GCS via signed URL — bypasses Cloud Run's 32 MiB request cap
      // that was silently 413-ing large phone videos.
      const data = await uploadVideo(
        selectedFile,
        {
          competition_id: competitionId,
          lift_type: liftType,
          weight: weightValue.toString(),
          ...(userId ? { user_id: userId } : { email }),
          delete_video_after_analysis: deleteAfter,
        },
        (pct) => setUploadProgress(pct)
      );

      console.log("Upload response:", data);

      if (data.url) {
        // Store user_id in localStorage for future uploads (especially for email-based uploads)
        if (data.user_id) {
          remember({ userId: data.user_id, email: userId ? null : email });
          console.log("Stored user_id:", data.user_id);
        }

        // Store attempt_id in localStorage if needed for later reference
        if (data.attempt_id) {
          console.log("Attempt created with ID:", data.attempt_id);
          localStorage.setItem('last_attempt_id', data.attempt_id);

          // Kick off analysis, then send the user to the status page so the
          // minutes-long wait isn't a dead end. The page polls by attempt id
          // and survives reload via its URL (T8).
          try {
            await triggerLiftingAnalysis(data.attempt_id);
          } catch (analyzeErr) {
            console.error("Auto-analyze failed:", analyzeErr);
          }

          toast({
            title: "Upload Successful!",
            description: "Analyzing your form — hang tight or check back in a couple minutes.",
            duration: 5000,
          });

          navigate(id ? `/lift/status/${data.attempt_id}?challenge=${id}` : `/lift/status/${data.attempt_id}`);
        } else {
          console.warn("No attempt_id received in the response");
          toast({
            title: "Upload Successful",
            description: "Video was uploaded but may not be fully linked to your profile. Please contact support if you don't see it in your profile.",
            duration: 5000,
          });

          // Navigate back to appropriate page
          if (id) {
            navigate(`/challenges/${id}`);
          } else {
            navigate('/');
          }
        }
      } else {
        console.error("No URL in the response:", data);
        setError("Upload completed but no video URL was returned");
      }
    } catch (err) {
      console.error("Upload error:", err);
      reportUploadError("UploadVideo", selectedFile, err, {
        liftType,
        competitionId: id || "1",
      });
      const axiosErr = err as { response?: { data?: { error?: string }; status?: number; headers?: unknown }; request?: unknown; message?: string };

      if (axiosErr.response) {
        console.error("Response error data:", axiosErr.response.data);
        console.error("Response status:", axiosErr.response.status);
        console.error("Response headers:", axiosErr.response.headers);

        let errorMsg = "Upload failed";
        if (axiosErr.response.data && axiosErr.response.data.error) {
          errorMsg = `${errorMsg}: ${axiosErr.response.data.error}`;
        } else if (axiosErr.response.status) {
          errorMsg = `${errorMsg} with status ${axiosErr.response.status}`;
        }
        setError(errorMsg);
      } else if (axiosErr.request) {
        console.error("Request error - no response received:", axiosErr.request);
        setError("No response received from server. Please check your connection.");
      } else {
        console.error("Error setting up request:", axiosErr.message);
        setError(`Error: ${axiosErr.message}`);
      }
    } finally {
      setIsUploading(false);
    }
  };

  return (
    <Layout>
      <motion.div
        initial={{ opacity: 0, y: 20 }}
        animate={{ opacity: 1, y: 0 }}
        className="min-h-screen bg-background py-12 px-4 sm:px-6 lg:px-8"
      >
        <div className="max-w-2xl mx-auto">
          {id ? (
            <Link
              to={`/challenges/${id}`}
              className="inline-flex items-center text-muted-foreground hover:text-foreground mb-8"
            >
              <ArrowLeft className="mr-2" size={16} />
              Back to Challenge
            </Link>
          ) : (
            <Link
              to="/"
              className="inline-flex items-center text-muted-foreground hover:text-foreground mb-8"
            >
              <ArrowLeft className="mr-2" size={16} />
              Back to Home
            </Link>
          )}

          <div className="bg-card rounded-lg shadow-lg overflow-hidden">
            <div className="p-6 sm:p-8">
              <div className="flex items-center gap-3 mb-6">
                <div className="p-2 bg-blue-500/10 rounded-lg">
                  <Upload className="w-6 h-6 text-blue-500" />
                </div>
                <h1 className="text-2xl font-bold">Upload Your Lift</h1>
              </div>

              <form onSubmit={handleSubmit} className="space-y-6">
                {!getUserId() && (
                  <div>
                    <label className="block text-sm font-medium mb-2">Email Address</label>
                    <input
                      type="email"
                      value={email}
                      onChange={(e) => setEmail(e.target.value)}
                      placeholder="Enter your email to link this upload"
                      className="w-full px-3 py-2 bg-background border border-input rounded-lg focus:outline-none focus:ring-2 focus:ring-primary"
                    />
                    <p className="text-xs text-muted-foreground mt-1">
                      No account needed! Your video will be linked to this email.
                    </p>
                  </div>
                )}

                <div>
                  <label className="block text-sm font-medium mb-2">Lift Type</label>
                  <select
                    value={liftType}
                    onChange={handleLiftTypeChange}
                    className="w-full px-3 py-2 bg-background border border-input rounded-lg focus:outline-none focus:ring-2 focus:ring-primary"
                  >
                    {autoOffered && (
                      <option data-testid="lift-type-automatic" value={AUTO_LIFT_TYPE}>Automatic</option>
                    )}
                    <option value="Squat">Squat</option>
                    <option value="Bench">Bench Press</option>
                    <option value="Deadlift">Deadlift</option>
                    <option value="Pushup">Pushup</option>
                    <option value="Situp">Situp</option>
                  </select>
                  {liftType === AUTO_LIFT_TYPE && (
                    <p className="text-xs text-muted-foreground mt-1">{AUTO_HELPER}</p>
                  )}
                </div>

                {!isBodyweightLift(liftType) && (
                  <div>
                    <label className="block text-sm font-medium mb-2">Weight (kg)</label>
                    <input
                      type="number"
                      value={weight}
                      onChange={(e) => setWeight(e.target.value)}
                      placeholder="Enter weight in kg"
                      className="w-full px-3 py-2 bg-background border border-input rounded-lg focus:outline-none focus:ring-2 focus:ring-primary"
                    />
                  </div>
                )}

                <DeleteAfterAnalysisCheckbox
                  id="upload-delete-after-analysis"
                  checked={deleteAfter}
                  disabled={isUploading}
                  onChange={(checked) => {
                    setDeleteAfter(checked);
                    setDeleteAfterAnalysis(checked);
                  }}
                />

                <div>
                  <label className="block text-sm font-medium mb-2">Video</label>
                  <div className="border-2 border-dashed border-input rounded-lg p-8 text-center">
                    <input
                      type="file"
                      accept="video/*"
                      onChange={handleFileSelect}
                      className="hidden"
                      id="video-upload"
                    />
                    <label
                      htmlFor="video-upload"
                      className="cursor-pointer flex flex-col items-center"
                    >
                      <Dumbbell className="w-8 h-8 text-muted-foreground mb-2" />
                      <span className="text-muted-foreground">
                        {selectedFile ? selectedFile.name : "Click to select a video file"}
                      </span>
                    </label>
                  </div>
                </div>

                {error && (
                  <div className="text-red-500 text-sm">{error}</div>
                )}

                {isUploading && (
                  <div className="space-y-1">
                    <div className="h-2 w-full rounded-full bg-muted overflow-hidden">
                      <div
                        className="h-full bg-primary transition-all duration-200"
                        style={{ width: `${uploadProgress >= 100 ? 100 : uploadProgress}%` }}
                      />
                    </div>
                    <p className="text-xs text-muted-foreground text-center">
                      {uploadProgress < 100
                        ? `Uploading ${uploadProgress}% — keep this page open`
                        : 'Finishing up…'}
                    </p>
                  </div>
                )}

                <button
                  type="submit"
                  disabled={isUploading || !selectedFile}
                  className="w-full bg-primary text-primary-foreground py-2 px-4 rounded-lg hover:bg-primary/90 disabled:opacity-50 disabled:cursor-not-allowed"
                >
                  {isUploading
                    ? (uploadProgress < 100 ? `Uploading ${uploadProgress}%` : "Finishing up…")
                    : "Upload Video"}
                </button>
              </form>
            </div>
          </div>
        </div>
      </motion.div>
    </Layout>
  );
};

export default UploadVideo; 