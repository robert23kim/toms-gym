import React from "react";
import { motion } from "framer-motion";
import Layout from "../components/Layout";

const About = () => {
  return (
    <Layout>
      <motion.div
        initial={{ opacity: 0, y: 20 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.5 }}
        className="max-w-4xl mx-auto"
      >
        <h1 className="font-display font-black text-4xl mb-6">About Tom’s Gym</h1>

        <div className="glass p-6 rounded-xl mb-8">
          <h2 className="text-2xl font-semibold mb-4">Our Mission</h2>
          <p className="text-muted-foreground mb-4">
            Tom’s Gym is a friend’s place on your phone. Record a set, the app counts the reps, and the
            regulars see it on the board.
          </p>
          <p className="text-muted-foreground mb-4">It’s a hobby project, run for the people who lift here.</p>
          <p className="text-muted-foreground">
            It started as one person’s way to keep a few friends lifting through the week. That’s still the
            whole idea.
          </p>
        </div>
        
        <div className="glass p-6 rounded-xl mb-8">
          <h2 className="text-2xl font-semibold mb-4">How It Works</h2>
          <div className="space-y-6">
            <div className="flex items-start space-x-4">
              <div className="w-14 h-14 bg-secondary rounded-full flex items-center justify-center text-2xl shrink-0">
                1
              </div>
              <div>
                <h3 className="text-xl font-medium mb-2">No signup — just your email</h3>
                <p className="text-muted-foreground">
                  There’s no account or password to create. Browse our available competitions, pick
                  the ones that match your lifting style, weight class, and schedule, and enter your
                  email to take part. Each competition has specific rules and requirements, so make
                  sure to read them carefully.
                </p>
              </div>
            </div>
            
            <div className="flex items-start space-x-4">
              <div className="w-14 h-14 bg-secondary rounded-full flex items-center justify-center text-2xl shrink-0">
                2
              </div>
              <div>
                <h3 className="text-xl font-medium mb-2">Recording Your Lifts</h3>
                <p className="text-muted-foreground">
                  Record a set on your phone and send it in. Keep your whole body in the frame.
                </p>
              </div>
            </div>
            
            <div className="flex items-start space-x-4">
              <div className="w-14 h-14 bg-secondary rounded-full flex items-center justify-center text-2xl shrink-0">
                3
              </div>
              <div>
                <h3 className="text-xl font-medium mb-2">Analysis and Results</h3>
                <p className="text-muted-foreground">
                  The app counts the reps, grades each one and draws them on your video. The board
                  updates as sets come in.
                </p>
              </div>
            </div>
          </div>
        </div>
      </motion.div>
    </Layout>
  );
};

export default About;
